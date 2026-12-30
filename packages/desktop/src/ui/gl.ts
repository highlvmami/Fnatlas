import type { Box } from './layout.ts';

/** Kutu başına durum: 0 sönük, 1 değişen, 2 doğrudan, 3 dolaylı etkilenen. */
export interface Mark {
  heat: 0 | 1 | 2 | 3;
  certain: boolean;
  /** Yanmanın başlama gecikmesi (sn). */
  delay: number;
}
/** Kırmızı, yeşil, mavi, güç (0-1). */
export type Tint = readonly [number, number, number, number];
const NONE: Tint = [0, 0, 0, 0];
export interface Palette {
  bg: number[];
  folder: number[];
  folder2: number[];
  file: number[];
  symbol: number[];
  type: number[];
  line: number[];
  accent: number[];
  heat: [number[], number[], number[]];
}

const VS = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 rect;
layout(location=2) in vec4 info;   // üst kutunun boyu, tür, derinlik, seçili
layout(location=3) in vec4 mark;   // ısı, kesin, gecikme, içeride yanan var
layout(location=4) in vec4 tint;   // katman rengi ve gücü
uniform vec4 view;                 // x, y, yakınlık, piksel oranı
uniform vec2 size;
out vec2 p; flat out vec2 half_; flat out vec4 vinfo; flat out vec4 vmark; flat out vec4 vtint; flat out float alpha; flat out float open_;
void main(){
  float z = view.z;
  float up = info.x * z;
  alpha = info.x < 0. ? 1. : smoothstep(98., 138., up);
  float near = smoothstep(.3, .42, z);          // dosya adı okunmadan içi açılmaz
  if (info.y >= 2.) alpha *= near;
  vec2 px = rect.zw * z;
  open_ = smoothstep(110., 190., sqrt(px.x * px.y)) * (info.y == 1. ? near : 1.);
  float glow = mark.x > 0. ? 14. : 1.;
  half_ = px * .5;
  p = (corner - .5) * (px + glow * 2.);
  vec2 at = (rect.xy - view.xy) * z + half_ + p;
  vinfo = info; vmark = mark; vtint = tint;
  if (alpha <= 0. || min(px.x, px.y) < .6) { gl_Position = vec4(2., 2., 0., 1.); return; }
  gl_Position = vec4(at / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 p; flat in vec2 half_; flat in vec4 vinfo; flat in vec4 vmark; flat in vec4 vtint; flat in float alpha; flat in float open_;
uniform vec3 colors[10];
uniform float time, motion, ratio;
out vec4 o;
float box(vec2 q, vec2 b, float r){ vec2 d = abs(q) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
void main(){
  int kind = int(vinfo.y);
  float r = min(kind == 0 ? 7. : kind == 1 ? 6. : 4., min(half_.x, half_.y) * .4);
  float d = box(p, half_, r);
  float aa = .75 / ratio;
  float inside = 1. - smoothstep(-aa, aa, d);
  vec3 fill = kind == 0 ? mix(colors[0], colors[1], mod(vinfo.z, 2.)) : kind == 1 ? colors[2] : kind == 3 ? colors[4] : colors[3];
  fill = mix(fill, vtint.rgb, vtint.a * (kind == 1 ? mix(1., .4, open_) : 1.));
  vec3 edge = colors[5];
  float width = 1.;
  float a = inside;
  vec3 c = fill;
  int heat = int(vmark.x);
  float lit = 0.;
  if (heat > 0) {
    float t = motion > .5 ? clamp((time - vmark.z) * 3.2, 0., 1.) : 1.;
    lit = t * t * (3. - 2. * t);
    float pulse = motion > .5 ? exp(-max(time - vmark.z, 0.) * 1.6) : 0.;
    vec3 hot = colors[6 + heat];
    bool here = vmark.w < .5;                 // kendisi mi yanıyor, içindeki mi
    float body = here ? (heat == 1 ? .92 : heat == 2 ? .62 : .42) : (1. - open_) * .45;
    if (vmark.y < .5) {                       // olası: taralı
      float s = smoothstep(.35, .5, abs(fract((p.x + p.y) / 9.) - .5) * 2.);
      body *= mix(.35, .95, s);
    }
    if (kind < 2 && here) body *= mix(1., .28, open_); // açık dosyanın içi okunaklı kalsın
    c = mix(c, hot, body * lit);
    edge = mix(edge, hot, lit);
    width = here ? 1.6 : 1.2;
    float halo = exp(-max(d, 0.) * (.38 - pulse * .2)) * (here ? .5 + pulse * .5 : .22) * (1. - inside) * lit;
    if (vmark.y < .5) halo *= .5;
    float line = 1. - smoothstep(width - aa, width + aa, -d);
    c = mix(c, edge, line * inside);
    if (vinfo.w > .5) { float sel = 1. - smoothstep(2.4 - aa, 2.4 + aa, -d); c = mix(c, colors[6], sel * inside); }
    c = mix(hot, c, inside);
    a = max(inside, halo);
  } else {
    if (vinfo.w > .5) { edge = colors[6]; width = 2.4; }
    float line = 1. - smoothstep(width - aa, width + aa, -d);
    c = mix(c, edge, line * (vinfo.w > .5 ? 1. : .9));
  }
  a *= alpha;
  if (a < .004) discard;
  o = vec4(c * a, a);
}`;

const STRIDE = 16;
const kindCode = (b: Box): number => (b.kind === 'folder' ? 0 : b.kind === 'file' ? 1 : b.kind === 'type' || b.kind === 'member' ? 3 : 2);

/** Bütün kutuları tek çağrıda çizer; gezinirken işlemciye iş düşmez. */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private buffer!: WebGLBuffer;
  private data = new Float32Array(0);
  private count = 0;
  private readonly loc = new Map<string, WebGLUniformLocation | null>();

  constructor(canvas: HTMLCanvasElement, onRestore: () => void) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 yok');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.loc.clear();
      this.setup();
      this.upload();
      onRestore();
    });
  }
  private setup(): void {
    const gl = this.gl;
    const compile = (type: number, src: string): WebGLShader => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'gölgelendirici');
      return s;
    };
    const p = (this.program = gl.createProgram()!);
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
      gl.vertexAttribDivisor(i + 1, 1);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  private upload(): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
  }

  setBoxes(boxes: Box[]): void {
    this.count = boxes.length;
    this.data = new Float32Array(boxes.length * STRIDE);
    boxes.forEach((b, i) => {
      let depth = 0;
      for (let p = b.parent; p; p = p.parent) depth++;
      const up = b.parent && b.parent.parent ? Math.sqrt(b.parent.w * b.parent.h) : -1;
      this.data.set([b.x, b.y, b.w, b.h, up, kindCode(b), depth, 0, 0, 1, 0, 0], i * STRIDE);
    });
    this.upload();
  }
  /** Yanma ve seçim. containers: içinde yanan yer olan kutular. */
  setMarks(marks: Map<number, Mark>, containers: Map<number, Mark>, selected: Set<number>, tint: (i: number) => Tint | null): void {
    for (let i = 0; i < this.count; i++) {
      const o = i * STRIDE, m = marks.get(i) ?? containers.get(i);
      this.data[o + 7] = selected.has(i) ? 1 : 0;
      this.data[o + 8] = m?.heat ?? 0;
      this.data[o + 9] = m && !m.certain ? 0 : 1;
      this.data[o + 10] = m?.delay ?? 0;
      this.data[o + 11] = m && !marks.has(i) ? 1 : 0;
      this.data.set(tint(i) ?? NONE, o + 12);
    }
    this.upload();
  }

  draw(view: { x: number; y: number; z: number }, w: number, h: number, ratio: number, p: Palette, time: number, motion: boolean): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(p.bg[0]!, p.bg[1]!, p.bg[2]!, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.count < 2) return;
    gl.useProgram(this.program);
    const u = (n: string): WebGLUniformLocation | null => {
      if (!this.loc.has(n)) this.loc.set(n, gl.getUniformLocation(this.program, n));
      return this.loc.get(n)!;
    };
    gl.uniform4f(u('view'), view.x, view.y, view.z, ratio);
    gl.uniform2f(u('size'), w, h);
    gl.uniform1f(u('time'), time);
    gl.uniform1f(u('motion'), motion ? 1 : 0);
    gl.uniform1f(u('ratio'), ratio);
    gl.uniform3fv(u('colors'), [p.folder, p.folder2, p.file, p.symbol, p.type, p.line, p.accent, ...p.heat].flat());
    gl.bindVertexArray(this.vao);
    // İlk kutu görünmeyen kök klasördür.
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < 4; i++) gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STRIDE * 4, STRIDE * 4 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count - 1);
  }
}
