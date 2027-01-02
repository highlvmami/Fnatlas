// GitHub Action'ın çalıştırdığı dosya: özeti çıkarır, iş özetine yazar ve PR'daki tek yorumu günceller.
// Repodaki kod çalıştırılmaz. Yalnızca GitHub'ın kendi adresine istek gider.
import { appendFileSync, readFileSync } from 'node:fs';
import { run } from '../packages/cli/src/cli.ts';
import { MARK } from '../packages/cli/src/pr.ts';

const { env } = process, lang = env.FNATLAS_LANG === 'tr' ? 'tr' : 'en', lines = [];
const args = ['pr', '--base', env.FNATLAS_BASE || 'HEAD^1'];
if (env.FNATLAS_FAIL_ON) args.push('--fail-on', env.FNATLAS_FAIL_ON);
const code = await run(args, { version: '', cwd: env.GITHUB_WORKSPACE || process.cwd(), lang, color: false, out: (s) => lines.push(s), err: (s) => console.error(s) });
if (code === 2) process.exit(2);
const body = lines.join('\n');
console.log(body);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, body + '\n');
if (env.FNATLAS_COMMENT !== 'false') await comment(body);
process.exit(code);

async function comment(text) {
  const event = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {}, pr = event.pull_request?.number, repo = env.GITHUB_REPOSITORY;
  if (!pr || !repo || !env.FNATLAS_TOKEN) return console.log('::notice::Fnatlas: no pull request here, only the job summary was written.');
  const api = `${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${repo}/issues`;
  const ask = async (url, method = 'GET', data) => {
    const r = await fetch(url, { method, headers: { authorization: `Bearer ${env.FNATLAS_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'fnatlas-action' }, ...(data ? { body: JSON.stringify(data) } : {}) });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    return r.json();
  };
  try {
    let mine;
    for (let page = 1; page <= 10 && !mine; page++) {
      const list = await ask(`${api}/${pr}/comments?per_page=100&page=${page}`);
      // Başkasının aynı işareti taşıyan yorumuna dokunulmaz.
      mine = list.find((c) => c.user?.type === 'Bot' && c.body?.startsWith(MARK));
      if (list.length < 100) break;
    }
    await (mine ? ask(`${api}/comments/${mine.id}`, 'PATCH', { body: text }) : ask(`${api}/${pr}/comments`, 'POST', { body: text }));
  } catch (e) {
    // Çataldan gelen PR'larda jeton yalnızca okuyabilir; denetim bu yüzden kalmaz.
    console.log(`::warning::Fnatlas: the comment could not be written (${e.message}). The job summary has the same text.`);
  }
}
