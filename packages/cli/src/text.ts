/** Terminal metinleri. */
export const TEXT = {
  tr: {
    help: `Kullanım: fnatlas <komut> [seçenekler]

  risk                 Commit öncesi özet: ne değişti, ne etkilenir, neyin testi yok
      --base <nokta>   HEAD yerine başka bir commit ya da branch ile karşılaştır
      --staged         Yalnızca git add ile hazırlanan dosyalar
      --fail-on <düzey> Risk bu düzeydeyse (medium, high) çıkış kodu 1 olsun
  impact <yer>         Bu yer değişse nereler etkilenir?
  without <yer>        Bu yer silinse neler bozulur? Dosyaya dokunmaz
  compare <a> [b]      İki branch birleşince nerede sorun çıkar? Kesin sorunda çıkış kodu 1
  path <yer> <yer>     İkisi arasındaki en kısa bağlantı yolu
  unused               Kullanılmıyor görünen kod ve dosyalar (yalnızca öneri)
  cycles               Birbirini döngüsel içe aktaran dosyalar
  api [adres]          API adresleri; tek adres kalırsa düğmeden tabloya yolu
  table [ad[.sütun]]   Tablolar; ad verilirse onu okuyan ve yazan yerler
  alerts               Korumasız adres, karşılıksız istek, döngüde sorgu
  tests [--run]        Değişiklikten etkilenen testler; --run ile çalıştırır
  score [commit]       Sağlık puanı ve kırılımı; --history geçmiş puanları da hesaplar
  copies               Kopyalanmış kod parçaları
  rules                fnatlas.rules.json kurallarına uymayan yerler; kesin ihlalde çıkış kodu 1
  packages             npm paketleri: kullanılan, kullanılmayan görünen, bildirilmemiş
  todos                Koddaki TODO, FIXME, HACK ve XXX notları
  together [dosya]     Hep birlikte değişen dosyalar
  diagram [--svg]      README için mimari şeması (Mermaid ya da SVG); --tests testleri de sayar
  pr [--base HEAD^1]   PR yorumu olarak yazılacak etki özeti (Markdown)
  history <yer>        Fonksiyonun geçmişi; --diff değişen satırları da yazar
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
    breaks: 'Bozulacak yerler', lonely: 'Başka kullananı kalmayacak', free: 'Bunu kullanan başka yer bulunmadı. Dinamik kullanım görülemez.',
    clash: { gone: 'Silinen yeri kullananlar', call: 'Uymayan çağrılar', same: 'İkisinin de değiştirdiği', touch: 'Göz atılacak yerler' }, noClash: 'Çakışan yer bulunmadı.',
    side: (c: number, f: number, n: number, i: number) => `${c} commit, ${f} dosyada ${n} değişiklik, ${i} etkilenen yer`,
    pr: {
      title: 'Bu PR neye dokunuyor', none: 'Kodun davranışını değiştiren bir şey bulunmadı.',
      level: { none: '', low: 'Risk düşük.', medium: 'Risk orta.', high: 'Risk yüksek.' },
      why: { broken: 'Yeni tanıma uymayan çağrı var.', 'maybe-broken': 'Yeni tanıma uymuyor olabilecek çağrı var.', untested: 'Testten ulaşılamayan değişiklik var.', wide: 'Etkisi geniş.' },
      counts: (f: number, c: number, n: number, sure: number, may: number) => `${f} dosyada ${c} fonksiyon ya da tür değişti. ${n} yer etkileniyor (${sure} kesin, ${may} olası).`,
      broken: 'Kırılan çağrılar', untested: 'Testi bulunamayan değişiklikler', changed: 'Değişenler', affected: 'Etkilenen yerler', tests: 'Çalıştırılması iyi olacak testler', line: 'satır', more: (n: number) => `… ${n} tane daha`,
      change: { added: 'eklendi', changed: 'değişti', removed: 'silindi' }, foot: 'Fnatlas kodu çalıştırmadan okuyarak çıkardı. Dinamik çağrılar görünmeyebilir.',
    },
    maybe: 'olası',
    more: (n: number) => `… ${n} tane daha (--all)`,
    noPath: 'Aralarında bağlantı yolu bulunamadı.',
    unusedHead: (n: number) => `Kullanılmıyor görünen ${n} yer. Öneridir; dinamik kullanım görülemez.`,
    unusedWhy: { file: 'hiçbir yerden içe aktarılmıyor', never: 'hiç kullanılmıyor', dead: 'yalnızca kullanılmayan koddan çağrılıyor' },
    weak: (n: number) => `${n} zayıf bağlantı çizilmedi`,
    none: 'Bulunamadı.', files: (n: number) => `${n} dosya`, lines: (n: number) => `${n} satır`,
    noRunner: 'Nasıl çalıştırılacağı bulunamadı (Vitest, Jest ve node --test desteklenir):',
    running: (r: string, d: string, n: number) => `${r}, ${d === '.' ? 'ana klasör' : d}, ${n} test dosyası`,
    git: 'Bu klasörde git bulunamadı.',
    score: 'Sağlık puanı', part: { complex: 'karmaşık fonksiyonlardaki satırlar', tests: 'testten ulaşılamayan fonksiyonlar', copies: 'kopyalanmış satırlar', cycles: 'döngüsel içe aktarmadaki dosyalar', big: '600 satırı aşan dosyalardaki satırlar' } as Record<string, string>,
    share: (s: number, b: number, o: number) => `%${(s * 100).toFixed(1).replace('.', ',')} (${b} / ${o})`, full: (f: number) => `%${Math.round(f * 100)} ve üstü tam kayıp`,
    formula: 'Puan = 100 - kayıpların toplamı. Kayıp = ağırlık × oran / tam kayıp oranı (en çok ağırlık kadar).',
    same: 'birebir (kesin)', similar: 'benzer (olası)', packs: 'Paketler', idle: 'Kullanılmıyor görünen', undeclared: "package.json'da yazmayan", mentioned: 'betikte ya da ayarda geçiyor',
    noRules: (f: string) => `Kural dosyası yok. Ana klasöre ${f} ekle; örnek README'de.`, both: (n: number, a: number, b: number) => `${n} ortak commit (${a} ve ${b} değişimden)`,
    needSymbol: (s: string) => `Bir fonksiyon ya da sınıf seç: ${s}`, noHistory: 'Commit edilmiş bir geçmişi yok.', moved: (s: string) => `buradan gelmiş: ${s}`,
  },
  en: {
    help: `Usage: fnatlas <command> [options]

  risk                 Pre-commit summary: what changed, what it affects, what has no test
      --base <ref>     Compare with another commit or branch instead of HEAD
      --staged         Only files staged with git add
      --fail-on <level> Exit with code 1 at this risk level (medium, high)
  impact <place>       What would a change here affect?
  without <place>      What would break if this were deleted? Touches no file
  compare <a> [b]      Where would merging two branches cause trouble? Exit code 1 if certain
  path <place> <place> Shortest chain of connections between the two
  unused               Code and files that look unused (suggestions only)
  cycles               Files that import each other in a cycle
  api [address]        API routes; a single match shows its path from button to table
  table [name[.column]] Tables; with a name, the code that reads and writes it
  alerts               Unprotected routes, unanswered requests, queries in loops
  tests [--run]        Tests affected by the change; --run runs them
  score [commit]       Health score and its breakdown; --history scores past commits too
  copies               Duplicated code
  rules                Places that break fnatlas.rules.json; exit code 1 on a certain violation
  packages             npm packages: used, seemingly unused, undeclared
  todos                TODO, FIXME, HACK and XXX notes in the code
  together [file]      Files that keep changing together
  diagram [--svg]      Architecture diagram for a README (Mermaid or SVG); --tests counts tests too
  pr [--base HEAD^1]   Impact summary to post on a pull request (Markdown)
  history <place>      History of a function; --diff prints the changed lines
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
    breaks: 'Places that would break', lonely: 'Left without other users', free: "Nothing else seems to use this. Dynamic use can't be seen.",
    clash: { gone: 'Uses of something deleted', call: 'Calls that no longer fit', same: 'Changed by both', touch: 'Worth a look' }, noClash: 'No conflicting places found.',
    side: (c: number, f: number, n: number, i: number) => `${c} commits, ${n} changes in ${f} files, ${i} places affected`,
    pr: {
      title: 'What this PR touches', none: 'Nothing that changes how the code behaves was found.',
      level: { none: '', low: 'Low risk.', medium: 'Medium risk.', high: 'High risk.' },
      why: { broken: 'Some calls no longer match the new definition.', 'maybe-broken': 'Some calls may no longer match the new definition.', untested: 'Some changes are not reached by any test.', wide: 'It reaches many places.' },
      counts: (f: number, c: number, n: number, sure: number, may: number) => `${c} functions or types changed in ${f} files. ${n} places are affected (${sure} certain, ${may} possible).`,
      broken: 'Broken calls', untested: 'Changes without a test', changed: 'Changed', affected: 'Affected places', tests: 'Tests worth running', line: 'line', more: (n: number) => `… ${n} more`,
      change: { added: 'added', changed: 'changed', removed: 'removed' }, foot: 'Fnatlas read the code without running it. Dynamic calls may be missing.',
    },
    maybe: 'possible',
    more: (n: number) => `… ${n} more (--all)`,
    noPath: 'No chain of connections between them.',
    unusedHead: (n: number) => `${n} places look unused. These are suggestions; dynamic use can't be seen.`,
    unusedWhy: { file: 'not imported anywhere', never: 'never used', dead: 'only called from unused code' },
    weak: (n: number) => `${n} weaker connections not drawn`,
    none: 'None found.', files: (n: number) => `${n} files`, lines: (n: number) => `${n} lines`,
    noRunner: "Couldn't tell how to run these (Vitest, Jest and node --test are supported):",
    running: (r: string, d: string, n: number) => `${r}, ${d === '.' ? 'root folder' : d}, ${n} test files`,
    git: 'No git repository in this folder.',
    score: 'Health score', part: { complex: 'lines in complex functions', tests: 'functions no test reaches', copies: 'duplicated lines', cycles: 'files in import cycles', big: 'lines in files over 600 lines' },
    share: (s: number, b: number, o: number) => `${(s * 100).toFixed(1)}% (${b} / ${o})`, full: (f: number) => `full loss at ${Math.round(f * 100)}%`,
    formula: 'Score = 100 - total loss. Loss = weight × share / full-loss share (never more than the weight).',
    same: 'identical (certain)', similar: 'similar (possible)', packs: 'Packages', idle: 'Seemingly unused', undeclared: 'Not in package.json', mentioned: 'mentioned in a script or config',
    noRules: (f: string) => `No rule file. Add ${f} to the root folder; see the README for an example.`, both: (n: number, a: number, b: number) => `${n} shared commits (of ${a} and ${b} changes)`,
    needSymbol: (s: string) => `Pick a function or class: ${s}`, noHistory: 'It has no committed history yet.', moved: (s: string) => `came from: ${s}`,
  },
};
export type Lang = keyof typeof TEXT;
