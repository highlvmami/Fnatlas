// Logo, banner ve yol çizimini üretir: npm install && npm run build
// Yazılar eğriye çevrilir; böylece her bilgisayarda aynı görünür.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import opentype from 'opentype.js';
import wawoff2 from 'wawoff2';
import { Resvg } from '@resvg/resvg-js';
import { logo } from './logo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

const load = async (p) => {
  const b = await wawoff2.decompress(readFileSync(path.join(here, 'node_modules/@fontsource', p)));
  return opentype.parse(new Uint8Array(b).buffer);
};
const F = {
  head: await load('bricolage-grotesque/files/bricolage-grotesque-latin-700-normal.woff2'),
  text: await load('bricolage-grotesque/files/bricolage-grotesque-latin-500-normal.woff2'),
  mono: await load('ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2'),
};
const width = (s, f, size) => F[f].getAdvanceWidth(s, size);
const text = (s, x, y, size, fill, f = 'mono', extra = '') =>
  `<path d="${F[f].getPath(s, x, y, size).toPathData(1)}" fill="${fill}" ${extra}/>`;

const themes = {
  light: { bg: '#F5F3EC', ink: '#1C2129', dim: '#5B6270', folder: '#ECE8DC', file: '#FFFFFF', line: '#D5CFBF', cell: '#DDD8CA', lit: '#F08700', near: '#F7B04E', far: '#FADDB0', onLit: '#1C2129' },
  dark: { bg: '#14171C', ink: '#F1EEE6', dim: '#9AA1AD', folder: '#1B1F26', file: '#232830', line: '#343B46', cell: '#39414D', lit: '#FFB02E', near: '#D98A1F', far: '#7D5A25', onLit: '#14171C' },
};

const DUR = 8;
// Hareket kapalıysa her şey yanmış hâliyle durur.
const reveal = (name, from, to) => `
@keyframes ${name}{0%,${from}%{opacity:0}${to}%,88%{opacity:1}97%,100%{opacity:0}}
.${name}{animation:${name} ${DUR}s ease-out infinite}`;
const style = (body) => `<style>${body}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>`;

function banner(t) {
  const W = 1280, H = 380, o = [];
  const folder = (x, y, w, h, name) => o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${t.folder}" stroke="${t.line}"/>`, text(name, x + 14, y + 23, 14, t.dim));
  const file = (x, y, w, h, name) => o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${t.file}" stroke="${t.line}"/>`, text(name, x + 11, y + 20, 13, t.ink));
  const cell = (x, y, w, h = 18) => o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${t.cell}"/>`);
  const lit = (cls, x, y, w, h, fill, name, color) => o.push(`<g class="${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}"/>${text(name, x + 8, y + h / 2 + 4.3, 12.5, color)}</g>`);

  folder(600, 36, 262, 308, 'public');
  file(614, 70, 234, 122, 'compose.js'); file(614, 206, 234, 124, 'feed.js');
  folder(894, 36, 350, 308, 'src');
  file(908, 70, 154, 260, 'routes.js'); file(1076, 70, 154, 150, 'posts.js'); file(1076, 234, 154, 96, 'db.js');
  cell(625, 132, 70); cell(701, 132, 136); cell(625, 156, 104); cell(735, 156, 60);
  cell(625, 236, 92); cell(723, 236, 60); cell(625, 292, 136); cell(767, 292, 50);
  cell(919, 100, 88); cell(919, 156, 132); cell(919, 180, 70); cell(919, 236, 104); cell(919, 292, 132);
  cell(1087, 100, 132); cell(1087, 162, 80); cell(1087, 186, 118);
  cell(1087, 264, 74); cell(1087, 288, 132);
  // değişen fonksiyon ve ona bağlı yerler
  cell(1087, 126, 132, 26); cell(919, 126, 132, 24); cell(919, 208, 132, 22); cell(625, 101, 150, 24); cell(625, 262, 150, 24);
  const link = (cls, d, c, dash = '') => o.push(`<path class="${cls}" d="${d}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`);
  link('b', 'M1087 139C1072 139 1066 138 1051 138', t.lit);
  link('b', 'M1087 139C1066 139 1072 219 1051 219', t.lit);
  link('d', 'M919 138C870 138 830 113 775 113', t.near);
  link('d', 'M919 219C870 219 830 274 775 274', t.near, '1 7');
  o.push(`<rect class="ring" x="1087" y="126" width="132" height="26" rx="4" fill="none" stroke="${t.lit}" stroke-width="3"/>`);
  lit('a', 1087, 126, 132, 26, t.lit, 'createPost()', t.onLit);
  lit('c', 919, 126, 132, 24, t.near, 'POST /posts', '#14171C');
  lit('c', 919, 208, 132, 22, t.near, 'PUT /posts', '#14171C');
  lit('e', 625, 101, 150, 24, t.far, 'onShareClick()', t === themes.dark ? t.ink : '#14171C');
  lit('e', 625, 262, 150, 24, t.far, 'refreshFeed()', t === themes.dark ? t.ink : '#14171C');

  const left = `
<g transform="translate(46 74) scale(.72)">${logo({ ink: t.ink, lit: t.lit, bg: t.bg })}</g>
${text('Fnatlas', 154, 146, 84, t.ink, 'head')}
${text('See what your change touches.', 58, 222, 32, t.ink, 'text')}
${text('A live map of your codebase,', 58, 266, 20, t.dim, 'text')}
${text('from the button to the database table.', 58, 294, 20, t.dim, 'text')}`;
  const css = reveal('a', 5, 8) + reveal('b', 13, 19) + reveal('c', 19, 24) + reveal('d', 29, 35) + reveal('e', 35, 40) + `
.ring{opacity:0;transform-origin:1153px 139px;animation:ring ${DUR}s ease-out infinite}
@keyframes ring{0%,6%{opacity:0;transform:scale(1)}7%{opacity:.9;transform:scale(1)}18%,100%{opacity:0;transform:scale(1.5,2.6)}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Fnatlas: See what your change touches.">
${style(css)}<rect width="${W}" height="${H}" rx="20" fill="${t.bg}"/>${left}
${o.join('\n')}</svg>`;
}

function yol(t) {
  const W = 1280, H = 186, o = [], y = 62, h = 84;
  const steps = [['Button', '#share'], ['API', 'POST /api/posts'], ['Service', 'createPost()'], ['Table', 'posts']];
  const w = 232, gap = (W - 80 - w * 4) / 3;
  steps.forEach(([kind, name], i) => {
    const x = 40 + i * (w + gap), r = i === 0 ? 42 : 12;
    if (i) {
      const x0 = x - gap + 8, x1 = x - 10;
      o.push(`<path d="M${x0} ${y + h / 2}H${x1}" stroke="${t.line}" stroke-width="4" stroke-linecap="round"/>`,
        `<path class="s${i}l" d="M${x0} ${y + h / 2}H${x1}" stroke="${t.lit}" stroke-width="4" stroke-linecap="round"/>`);
    }
    const shape = (fill, stroke) => i === 3
      ? `<path d="M${x} ${y + 12}V${y + h - 12}C${x} ${y + h + 4} ${x + w} ${y + h + 4} ${x + w} ${y + h - 12}V${y + 12}" fill="${fill}" stroke="${stroke}" stroke-width="2"/><ellipse cx="${x + w / 2}" cy="${y + 12}" rx="${w / 2}" ry="12" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
      : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    const ty = y + h / 2 + (i === 3 ? 13 : 7), tx = x + w / 2 - width(name, 'mono', 19) / 2;
    o.push(text(kind, x + w / 2 - width(kind, 'text', 17) / 2, y - 18, 17, t.dim, 'text'));
    o.push(shape(t.file, t.line), text(name, tx, ty, 19, t.ink));
    o.push(`<g class="s${i}">${shape(t.lit, t.lit)}${i === 3 ? `<ellipse cx="${x + w / 2}" cy="${y + 12}" rx="${w / 2}" ry="12" fill="none" stroke="${t.onLit}" stroke-opacity=".45" stroke-width="2"/>` : ''}${text(name, tx, ty, 19, t.onLit)}</g>`);
  });
  const css = reveal('s0', 4, 8) + reveal('s1l', 12, 17) + reveal('s1', 17, 21) + reveal('s2l', 25, 30) + reveal('s2', 30, 34) + reveal('s3l', 38, 43) + reveal('s3', 43, 47);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Button, API, service, table">
${style(css)}<rect width="${W}" height="${H}" rx="20" fill="${t.bg}"/>
${o.join('\n')}</svg>`;
}

mkdirSync(path.join(root, 'assets/logo'), { recursive: true });
mkdirSync(path.join(root, 'docs'), { recursive: true });
for (const [n, t] of Object.entries(themes))
  writeFileSync(path.join(root, `assets/logo/fnatlas-${n}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${logo(t)}\n</svg>\n`);
for (const [n, t] of Object.entries(themes)) {
  writeFileSync(path.join(root, `docs/banner-${n}.svg`), banner(t));
  writeFileSync(path.join(root, `docs/path-${n}.svg`), yol(t));
}

// Uygulama simgesi: koyu zemin üzerinde logo. Küçük boyutlarda logo zemini daha çok doldurur.
const icon = (px) => {
  const k = px <= 24 ? 0.86 : px <= 48 ? 0.78 : 0.7;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="${themes.dark.bg}"/><g transform="translate(${64 * (1 - k)} ${64 * (1 - k)}) scale(${k})">${logo(themes.dark)}</g></svg>`;
  return { svg, png: new Resvg(svg, { fitTo: { mode: 'width', value: px } }).render().asPng() };
};
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = sizes.map((px) => icon(px).png);
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((px, i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(px % 256, at);
  head.writeUInt8(px % 256, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(pngs[i].length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += pngs[i].length;
});
mkdirSync(path.join(root, 'assets/icon'), { recursive: true });
writeFileSync(path.join(root, 'assets/icon/icon.ico'), Buffer.concat([head, ...pngs]));
writeFileSync(path.join(root, 'assets/icon/icon.svg'), icon(512).svg + '\n');
writeFileSync(path.join(root, 'assets/icon/icon-512.png'), icon(512).png);
