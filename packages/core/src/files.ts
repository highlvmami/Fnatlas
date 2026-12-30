import { execFile } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import ignore from 'ignore';

/** Bağlantıları çözülen uzantılar. */
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
/** Haritada görünen ama (henüz) çözümlenmeyen metin dosyaları. */
const SHOWN = /\.(?:html?|css|scss|less|json|jsonc|md|sql|svelte|vue|go|py|cs|ya?ml|toml|sh|ps1|xml|graphql|prisma)$/i;
const LOCKS = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|go\.sum)$/i;
const GENERATED = /\.min\.(?:js|css|mjs)$|\.d\.[cm]?ts$|\.map$/i;
/** Git olmasa da girilmeyen klasörler. */
const SKIP_DIRS = new Set(['.git', '.hg', '.svn', 'node_modules', 'bower_components', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', 'coverage', '__pycache__', '.venv', 'venv']);

const SECRET = [
  /^\.env(?:\..*)?$/i, /\.env$/i, /^\.envrc$/i, /^\.dev\.vars/i,
  /\.(?:pem|key|pfx|p12|p8|jks|keystore|kdbx|ppk|asc|gpg|cer|crt|der)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)/i, /^\.(?:npmrc|netrc|pgpass|htpasswd|git-credentials|pypirc)$/i,
  /^(?:credentials|secrets?)(?:\..*)?\.(?:json|ya?ml|toml|txt|ini)$/i, /^(?:credentials|secrets?)\.(?:json|ya?ml|toml|txt|ini)$/i,
  /^service-?account.*\.json$/i, /^google-services\.json$/i, /^local\.settings\.json$/i,
];
const SAFE_ENV = /^\.env\.(?:example|sample|template)$/i;

/** İçeriği asla okunmayacak dosya mı? Git'e eklenmiş olması sonucu değiştirmez. */
export function isSecret(file: string): boolean {
  const base = file.split('/').pop() ?? file;
  return !SAFE_ENV.test(base) && SECRET.some((r) => r.test(base));
}
export const isCode = (f: string): boolean => CODE.test(f) && !GENERATED.test(f);
export const isShown = (f: string): boolean =>
  !isSecret(f) && !LOCKS.test(f) && !GENERATED.test(f) && (CODE.test(f) || SHOWN.test(f)) && !f.split('/').some((p) => SKIP_DIRS.has(p));

const GIT_SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=NUL', '-c', 'core.pager=cat', '-c', 'diff.external='];

/** Yalnızca okuyan git çağrısı; repodaki ayarların program başlatması engellenir. */
export function git(root: string, args: string[]): Promise<string> {
  return new Promise((ok, no) => {
    execFile('git', [...GIT_SAFE, ...args], { cwd: root, windowsHide: true, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' } }, (e, out) => (e ? no(e) : ok(out)));
  });
}

export interface ScanOptions {
  /** Kullanıcının eklediği .gitignore biçimindeki kalıplar. */
  exclude?: string[];
}

/** Repodaki gösterilecek dosyalar, sıralı ve göreli. */
export async function listFiles(root: string, opt: ScanOptions = {}): Promise<string[]> {
  const extra = ignore().add(opt.exclude ?? []);
  let files: string[];
  try {
    files = (await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])).split('\0').filter(Boolean);
  } catch {
    files = await walk(root);
  }
  const unique = [...new Set(files)].filter((f) => isShown(f) && !extra.ignores(f));
  const alive = await Promise.all(unique.map(async (f) => ((await isFile(path.join(root, f))) ? f : null)));
  return alive.filter((f): f is string => f !== null).sort();
}

const isFile = async (p: string): Promise<boolean> => {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
};

/** Git yoksa klasör klasör, .gitignore dosyalarına uyarak gezer. */
async function walk(root: string): Promise<string[]> {
  const out: string[] = [];
  const visit = async (dir: string, rules: { base: string; ig: ReturnType<typeof ignore> }[]): Promise<void> => {
    let own = rules;
    try {
      own = [...rules, { base: dir, ig: ignore().add(await readFile(path.join(root, dir, '.gitignore'), 'utf8')) }];
    } catch {
      /* bu klasörde .gitignore yok */
    }
    const hidden = (rel: string): boolean => own.some(({ base, ig }) => ig.ignores(base ? rel.slice(base.length + 1) : rel));
    for (const e of await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !hidden(rel + '/')) await visit(rel, own);
      } else if (e.isFile() && !hidden(rel)) out.push(rel);
    }
  };
  await visit('', []);
  return out;
}

/** Tek bir dosya .gitignore kapsamında mı? (Canlı izlemede yeni dosyalar için.) */
export async function ignoredByGit(root: string, files: string[]): Promise<Set<string>> {
  if (!files.length) return new Set();
  try {
    return new Set((await git(root, ['check-ignore', '-z', '--', ...files])).split('\0').filter(Boolean));
  } catch {
    return new Set(); // çıkış kodu 1: hiçbiri kapsamda değil
  }
}
