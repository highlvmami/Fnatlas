/** Terminal metinleri. */
export const TEXT = {
  tr: {
    help: `Kullanım: fnatlas <komut> [seçenekler]

  risk                 Commit öncesi özet: ne değişti, ne etkilenir, neyin testi yok
      --base <nokta>   HEAD yerine başka bir commit ya da branch ile karşılaştır
      --staged         Yalnızca git add ile hazırlanan dosyalar
      --fail-on <düzey> Risk bu düzeydeyse (medium, high) çıkış kodu 1 olsun
  impact <yer>         Bu yer değişse nereler etkilenir?
  path <yer> <yer>     İkisi arasındaki en kısa bağlantı yolu
  unused               Kullanılmıyor görünen kod ve dosyalar (yalnızca öneri)
  cycles               Birbirini döngüsel içe aktaran dosyalar
  api [adres]          API adresleri; tek adres kalırsa düğmeden tabloya yolu
  table [ad[.sütun]]   Tablolar; ad verilirse onu okuyan ve yazan yerler
  alerts               Korumasız adres, karşılıksız istek, döngüde sorgu
  tests [--run]        Değişiklikten etkilenen testler; --run ile çalıştırır
  open [klasör]        Haritayı aç

<yer>: ad, dosya, dosya#ad ya da dosya:satır
Ortak seçenekler: --json, --all (listeleri kısaltma), -C <klasör>, --lang tr|en, --version`,
    unknown: (c: string) => `Bilinmeyen komut: ${c}. Komutlar için: fnatlas help`,
    noPlace: (s: string) => `Haritada bulunamadı: ${s}`,
    many: (s: string) => `"${s}" birden çok yerde var, dosya#ad biçiminde yaz:`,
    need: (s: string) => `Eksik bilgi: ${s}`,
    badOption: (s: string) => `Geçersiz seçenek: ${s}`,
    scanning: 'Taranıyor…',
    level: { none: 'YOK', low: 'DÜŞÜK', medium: 'ORTA', high: 'YÜKSEK' },
    risk: 'Risk',
    versus: (b: string, f: number, c: number) => `${b} ile karşılaştırma: ${f} dosya, ${c} değişiklik`,
    noChange: (n: number) => (n ? `${n} dosya değişmiş, ama kodun davranışını değiştiren bir şey bulunmadı.` : 'Değişiklik yok.'),
    why: { broken: 'Yeni tanıma uymayan çağrı var', 'maybe-broken': 'Yeni tanıma uymuyor olabilecek çağrı var', untested: 'Testten ulaşılamayan değişiklik var', wide: 'Etkisi geniş' },
    changed: 'Değişen', broken: 'Kırılan çağrılar', untested: 'Testi bulunamayan', affected: 'Etkilenen', direct: 'doğrudan', indirect: 'dolaylı', tests: 'Etkilenen testler',
    change: { added: '+', changed: '~', removed: '-' },
    few: (g: number, m: string) => `${g} değer veriyor, ${m} gerekiyor`, removed: 'artık yok', noRoute: 'isteğinin sunucuda karşılığı kalmadı',
    api: 'API adresleri', tables: 'Tablolar', mode: { read: 'Okuyanlar', write: 'Yazanlar', define: 'Tanımlayanlar' },
    step: { button: 'Düğme', code: 'Kod', request: 'İstek', route: 'Adres', guard: 'Ara katman', table: 'Tablo' },
    alert: { unguarded: 'Korumasız görünen adresler', missing: 'Sunucuda karşılığı olmayan istekler', loop: 'Döngüde sorgu', uncalled: 'Arayüzden çağrılmayan adresler' },
    maybe: 'olası',
    more: (n: number) => `… ${n} tane daha (--all)`,
    noPath: 'Aralarında bağlantı yolu bulunamadı.',
    unusedHead: (n: number) => `Kullanılmıyor görünen ${n} yer. Öneridir; dinamik kullanım görülemez.`,
    unusedWhy: { file: 'hiçbir yerden içe aktarılmıyor', never: 'hiç kullanılmıyor', dead: 'yalnızca kullanılmayan koddan çağrılıyor' },
    none: 'Bulunamadı.', files: (n: number) => `${n} dosya`, lines: (n: number) => `${n} satır`,
    noRunner: 'Nasıl çalıştırılacağı bulunamadı (Vitest, Jest ve node --test desteklenir):',
    running: (r: string, d: string, n: number) => `${r}, ${d === '.' ? 'ana klasör' : d}, ${n} test dosyası`,
    git: 'Bu klasörde git bulunamadı.',
  },
  en: {
    help: `Usage: fnatlas <command> [options]

  risk                 Pre-commit summary: what changed, what it affects, what has no test
      --base <ref>     Compare with another commit or branch instead of HEAD
      --staged         Only files staged with git add
      --fail-on <level> Exit with code 1 at this risk level (medium, high)
  impact <place>       What would a change here affect?
  path <place> <place> Shortest chain of connections between the two
  unused               Code and files that look unused (suggestions only)
  cycles               Files that import each other in a cycle
  api [address]        API routes; a single match shows its path from button to table
  table [name[.column]] Tables; with a name, the code that reads and writes it
  alerts               Unprotected routes, unanswered requests, queries in loops
  tests [--run]        Tests affected by the change; --run runs them
  open [folder]        Open the map

<place>: a name, file, file#name or file:line
Common options: --json, --all (don't shorten lists), -C <folder>, --lang tr|en, --version`,
    unknown: (c: string) => `Unknown command: ${c}. For a list: fnatlas help`,
    noPlace: (s: string) => `Not found on the map: ${s}`,
    many: (s: string) => `"${s}" exists in several places, write it as file#name:`,
    need: (s: string) => `Missing: ${s}`,
    badOption: (s: string) => `Invalid option: ${s}`,
    scanning: 'Scanning…',
    level: { none: 'NONE', low: 'LOW', medium: 'MEDIUM', high: 'HIGH' },
    risk: 'Risk',
    versus: (b: string, f: number, c: number) => `Compared with ${b}: ${f} files, ${c} changes`,
    noChange: (n: number) => (n ? `${n} files changed, but nothing that alters what the code does.` : 'No changes.'),
    why: { broken: 'Some calls no longer match the new definition', 'maybe-broken': 'Some calls may no longer match the new definition', untested: 'Some changes are not reached by any test', wide: 'Wide impact' },
    changed: 'Changed', broken: 'Broken calls', untested: 'No test found', affected: 'Affected', direct: 'direct', indirect: 'indirect', tests: 'Affected tests',
    change: { added: '+', changed: '~', removed: '-' },
    few: (g: number, m: string) => `passes ${g}, needs ${m}`, removed: 'no longer exists', noRoute: 'no longer has a route on the server',
    api: 'API routes', tables: 'Tables', mode: { read: 'Read by', write: 'Written by', define: 'Defined in' },
    step: { button: 'Button', code: 'Code', request: 'Request', route: 'Route', guard: 'Middleware', table: 'Table' },
    alert: { unguarded: 'Routes that look unprotected', missing: 'Requests the server does not answer', loop: 'Queries in loops', uncalled: 'Routes the interface never calls' },
    maybe: 'possible',
    more: (n: number) => `… ${n} more (--all)`,
    noPath: 'No chain of connections between them.',
    unusedHead: (n: number) => `${n} places look unused. These are suggestions; dynamic use can't be seen.`,
    unusedWhy: { file: 'not imported anywhere', never: 'never used', dead: 'only called from unused code' },
    none: 'None found.', files: (n: number) => `${n} files`, lines: (n: number) => `${n} lines`,
    noRunner: "Couldn't tell how to run these (Vitest, Jest and node --test are supported):",
    running: (r: string, d: string, n: number) => `${r}, ${d === '.' ? 'root folder' : d}, ${n} test files`,
    git: 'No git repository in this folder.',
  },
};
export type Lang = keyof typeof TEXT;
