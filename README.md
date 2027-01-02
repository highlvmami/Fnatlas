<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg" />
    <img src="docs/banner-light.svg" alt="Fnatlas: See what your change touches." width="100%" />
  </picture>
</p>

<p align="center">
  <img alt="Sürüm: 0.9.0 adayı" src="https://img.shields.io/badge/s%C3%BCr%C3%BCm-0.9.0%20aday%C4%B1-F08700" />
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows%20x64-1C2129" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6" />
  <img alt="Kod bilgisayarda kalır" src="https://img.shields.io/badge/kod-bilgisayar%C4%B1nda%20kal%C4%B1r-2E7D5B" />
  <a href="LICENSE"><img alt="Lisans: MIT" src="https://img.shields.io/badge/lisans-MIT-5B6270" /></a>
</p>

<p align="center"><b>Türkçe</b> · <a href="README.en.md">English</a> · <a href="PLAN.md">Tasarım ve plan</a> · <a href="SURUM_NOTLARI.txt">Sürüm notları</a></p>

Fnatlas, bir kod reposunu gezilebilir, canlı bir haritaya çevirir. Bir dosyayı kaydedersin; değişen fonksiyon ve onu kullanan her yer haritada yanar.

> [!NOTE]
> İlk altı aşama tamamlandı, ama henüz sürüm yayımlanmadı. O zamana kadar [kaynaktan derleyebilirsin](#kurulum). Yapılmamış özellikler aşağıda **planlanan** diye işaretli.

![Bir değişikliğin etkisi haritada yanıyor](docs/ekran-etki.png)

*Fnatlas'ın kendi kodunda `parseJsonc` değiştirilip kaydedildi: değişen yer en parlak, doğrudan kullananlar parlak, dolaylı olanlar soluk.*

## Neler yapıyor?

- **Harita:** Klasör, dosya ve fonksiyonlar iç içe kutulardır; ayrıntı yakınlaştıkça açılır.
- **Canlı etki:** Dosyayı kaydettiğinde etkilenen yerler yanar. Yalnızca yorum ya da boşluk değiştiyse hiçbir şey yanmaz.
- **Etki geçmişi:** Her kaydın etkisi saklanır, sonradan yeniden gösterilir.
- **Değişse ne etkilenir?** Koda dokunmadan önce etkiyi gösterir.
- **Silsem ne olur?** Bir fonksiyon, dosya ya da klasör silinse bozulacak satırları ve boşa çıkacak kodu gösterir. Dosyaya dokunmaz.
- **Neden bağlı?** Her bağlantının kanıt satırını ve gerekçesini gösterir.
- **İki yer arasındaki yol:** Bir fonksiyondan diğerine en kısa bağlantı zincirini çizer.
- **Commit riski:** Commit'ten önce ne değişti, nereler etkilenir, neyin testi yok ve hangi çağrılar kırıldı, tek listede.
- **Branch karşılaştırma:** İki branch birleşince Git'in haber vermeyeceği kırılmaları bulur: birinin sildiğini öbürünün kullanması ya da artık uymayan çağrılar.
- **Etkilenen testler:** Yalnızca değişikliğe dokunan testleri bulur; düğmeye basınca çalıştırır.
- **Hatadan haritaya:** Terminaldeki ya da tarayıcıdaki hata çıktısını yapıştırırsın; geçtiği fonksiyonlar haritada sırayla yanar.
- **Kontrol listesi:** Etkilenen yerleri baktıkça işaretlersin. Commit riskinde, değişiklik yeniden değişirse ona bağlı işaretler düşer.
- **Odak görünümü:** Seçtiğin yerin 1-3 adım çevresi kalır, gerisi silikleşir.
- **Bağlantı düzeltme:** Yanlış bağlantıyı gizler, bulunamayanı eklersin. Yalnızca bilgisayarında saklanır.
- **Elle yerleştirme:** Dosya ve klasör kutularını sürükleyip haritayı kendine göre düzenlersin.
- **Notlar ve etiketler:** Haritadaki her yere not düşersin. Bilgisayarında kalır, istersen tek dosyaya aktarırsın.
- **Rehberli tur:** Sıralı duraklarla projeyi yeni birine haritada anlatırsın.
- **Çalışma kaydı:** Programını sen başlatınca çalıştırır, gerçekten çalışan fonksiyonları haritada oynatır. Değişken değerlerini okumaz. Kod analizinin bulamadığı çağrıları da gösterir.
- **Birden çok repo:** Arayüz, sunucu ve ortak paket ayrı repolardaysa hepsini tek haritada açarsın. Etki repolar arasında da yanar.
- **PR özeti:** İstediğin repoya eklediğin bir GitHub Action, her PR'ın neye dokunduğunu tek bir yorum olarak yazar.
- **Paylaşma:** Haritayı tarayıcıda açılan tek bir HTML dosyası ya da görsel olarak kaydedersin. Kaynak kod yalnızca sen istersen girer.
- **README şeması:** Klasörler arasındaki bağlantıları SVG ya da Mermaid olarak çizer.
- **Mini pencere:** Üstte kalan küçük bir pencere son kaydın etkisini gösterir (`Ctrl M`).
- **Kaldığın yerden devam:** Repo yeniden açılınca kamera, seçim, son baktığın yerler ve commit'lenmemiş dosyalar gelir.
- **Sağlık:** Kullanılmıyor görünen ve kopyalanmış kod, döngüsel içe aktarmalar, en karmaşık fonksiyonlar, testten ulaşılamayan yerler, npm paketleri ve TODO'lar. Yalnızca öneridir, hiçbir şey silinmez.
- **Sağlık puanı:** 100 üzerinden bir puan, neyin kaç puan götürdüğü ve geçmiş commit'lerdeki seyri. Formülü programda ve [planda](PLAN.md#geçmiş-ve-sağlık-050) yazar.
- **Mimari kurallar:** "Arayüz veritabanına doğrudan erişemez" gibi kurallar yazarsın; uymayan bağlantıyı kaydettiğin anda, haritada ve terminalde görürsün.
- **Zaman çubuğu:** Projenin dosya dosya nasıl büyüdüğünü haritada izlersin.
- **Birlikte değişenler:** Kodda bağlantısı olmadığı hâlde hep aynı commit'te değişen dosyaları bulur.
- **Fonksiyonun geçmişi:** Adı değişse ya da başka dosyaya taşınsa da bir fonksiyonun geçirdiği değişiklikler.
- **Renk katmanları:** Harita değişim sıklığına, karmaşıklığa, test durumuna, hazır `lcov` raporuna, kopya koda, kural ihlallerine ya da TODO'lara göre boyanır.
- **Arama ve kod önizleme:** `Ctrl K` ile bul, haritada oraya uç, satırı düzenleyicinde aç.
- **Terminal ve VS Code:** Aynı bilgiler `fnatlas` komutunda ve fonksiyonların üstünde.
- **Klavye, tema, dil:** Harita fare olmadan gezilir. Açık ve koyu tema, Türkçe ve İngilizce arayüz var.
- **Diller:** TypeScript, JavaScript, Vue, Svelte, Python, Go ve C#. Dilin kendisinin kurulu olması gerekmez.

![Seçili fonksiyon, onu kullananlar ve "Neden bağlı?" açıklaması](docs/ekran-secim.png)

![Commit riski: kırılan çağrılar, testi olmayan yerler ve etkilenen testler](docs/ekran-risk.png)

![Yapıştırılan hata çıktısının geçtiği yerler haritada sırayla yanıyor](docs/ekran-hata.png)

![Sağlık puanı, kırılımı ve geçmiş commit'lerdeki seyri](docs/ekran-saglik.png)

![Zaman çubuğu haritayı eski bir commit'e götürüyor](docs/ekran-gecmis.png)

![Örnek bir projede iki branch birleşince kırılacak yerler](docs/ekran-branch.png)

![Rehberli tur, notlu yerler ve durak açıklaması](docs/ekran-tur.png)

![Çalışma kaydı: gerçekten çalışan fonksiyonlar adım adım yanıyor](docs/ekran-kayit.png)

![Üç repo tek haritada: ortak paketteki değişiklik sunucuyu ve arayüzü yakıyor](docs/ekran-coklu.png)

Fnatlas'ın kendi kodu, `fnatlas diagram --svg` ile:

![Fnatlas'ın klasörleri ve aralarındaki bağlantılar](docs/sema.svg)

## Düğmeden tabloya

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/path-dark.svg" />
    <img src="docs/path-light.svg" alt="Düğme, API, servis ve tablo arasındaki yol" width="100%" />
  </picture>
</p>

Soldaki **Yollar** sekmesi, arayüz ile veritabanı arasındaki zinciri koddan çıkarır. Veritabanına bağlanmaz, programı çalıştırmaz.

| Soru | Fnatlas'ın cevabı |
|---|---|
| Bu düğme aslında ne yapıyor? | Düğmeden isteğe, API adresine, ara katmanlara, fonksiyonlara ve tabloya kadar yolu çizer. |
| Bu sütunu değiştirsem ne bozulur? | Tersten izler: sütunu okuyan ve yazan kod, bu verinin ulaştığı adresler ve düğmeler. |
| Bu adresi kim çağırıyor? | Her API adresinin arayüzde kullanıldığı yerleri listeler. Adres değişirse eskisine istek atanları uyarır. |
| Gözden kaçan ne var? | Korumasız görünen adresler, sunucuda karşılığı olmayan istekler, döngüde çalışan sorgular ve hiç çağrılmayan adresler. |
| Hangi ortam değişkenleri gerekli? | Kodda geçen adları ve yerlerini gösterir; `.env` dosyasını açmaz. |

![Bir düğmeden veritabanı tablosuna giden yol, haritada ve adım adım](docs/ekran-yol.png)

## Bilmediğini söyleyen harita

Hiçbir kod analizi her bağlantıyı bulamaz. Fnatlas emin olduğu ile tahmin ettiğini ayırır:

| | Haritada | Anlamı |
|---|---|---|
| **Kesin** | düz çizgi | Derleyici tek bir hedef buldu |
| **Olası** | kesikli çizgi | Birden çok aday var ya da ad çalışma anında kuruluyor |
| **Çözülemeyen** | dosya başına sayı | Hedef bulunamadı; gizlenmez |

### Ölçülen doğruluk (0.9.0)

18 küçük örnek projede, kod okunarak elle yazılmış 613 bağlantı:

| | Sonuç |
|---|---|
| Bulunan | 612 / 613 |
| Kaçırılan | 1 (`eval` ile yapılan çağrı) |
| "Kesin" denip doğru çıkan | 584 / 584 |
| "Olası" denip doğru çıkan | 28 / 28 |

Gerçek projelerde, dilin kendi aracıyla karşılaştırınca:

| Dil | Örnek proje | Gerçek proje |
|---|---|---|
| TypeScript, JavaScript | 361 / 362 | aşağıda, elle bakıldı |
| C# | 74 / 74 | Üç projede C# derleyicisinin bulduğu 25.900 bağlantının %98,9'u bulundu; "kesin" denenlerin yaklaşık %0,3'ü derleyicinin listesinde yok |
| Python | 64 / 64 | Jedi çözümleyicisinin bulduğu 1.334 bağlantının %99,3'ü bulundu |
| Go | 59 / 59 | Rastgele 44 bağlantının 44'ü doğru; kaçırılan oranı ölçülmedi |
| Vue, Svelte | 54 / 54 | Svelte bir projede elle denendi, Vue gerçek projede denenmedi |

Yol takibi ayrıca bir Express örneğinde ölçüldü: elle yazılmış 54 satırın (adres, istek, düğme, tablo, uyarı) hepsi bulundu, yanlış çıkmadı.

Örnek projeler bilerek küçük; gerçek kodda sonuç daha düşük olabilir. Gerçek bir Express projesinde (LumoraSocial) 0.1.0 ile ayrıca elle bakıldı: rastgele seçilen 55 "kesin" bağlantının hepsi, 45 "olası" bağlantının 41'i doğruydu. "Olası" kuralları daha önce aynı projeye bakılarak düzeltildiği için bu ikinci sayı iyimser olabilir. Aynı projede 1.203 çağrının hedefi repoda bulunamadı; program bu sayıyı gizlemez.

## İlkeler

- **Ücretsiz ve sınırsız.** Hesap, API anahtarı, kota ve yapay zekâ özelliği yok.
- **Kod bilgisayarında kalır.** İnternet yalnızca güncelleme kontrolü ve isteğe bağlı GitHub özelliği için kullanılır.
- **Kodunu kendiliğinden çalıştırmaz.** Testler ve çalışma anı kaydı yalnızca sen başlatınca çalışır.
- **Gizli dosyaları açmaz.** `.env`, anahtarlar ve `.gitignore` kapsamındakiler atlanır.

## Yol haritası

| Aşama | Sürüm | Neler gelecek | Durum |
|---|---|---|---|
| 1. Temel | 0.1 | Harita, arama, kod önizleme, canlı etki, etki geçmişi, iki yer arasındaki yol, "neden bağlı?", TypeScript/JavaScript | hazır, yayın bekliyor |
| 2. Günlük kullanım | 0.2 | Commit öncesi risk özeti, etkilenen testler, kırılan çağrı uyarısı, kullanılmayan kod, VS Code eklentisi, terminal komutu, İngilizce arayüz | hazır, yayın bekliyor |
| 2. aşamanın devamı | 0.2.1 | Hatadan haritaya, mini pencere, odak görünümü, kontrol listesi, bağlantı düzeltme, kaldığın yerden devam | hazır, yayın bekliyor |
| 3. Yol takibi | 0.3 | Düğmeden tabloya yol, API listesi, sütun etkisi, korumasız adresler, döngüde sorgu | hazır, yayın bekliyor |
| 4. Diller | 0.4 | Go, Svelte ve Vue, Python, C# | hazır, yayın bekliyor |
| 5. Geçmiş ve sağlık | 0.5 | Zaman çubuğu, birlikte değişen dosyalar, fonksiyonun geçmişi, kopya kod, mimari kurallar, sağlık puanı, npm paketleri, TODO'lar | hazır, yayın bekliyor |
| 6. İleri | 0.6 | "Silsem ne olur?", branch karşılaştırma, elle yerleştirme, notlar, rehberli tur | hazır, yayın bekliyor |
| 6. aşamanın devamı | 0.7 | README şeması, tek HTML ve görsel olarak paylaşma | hazır, yayın bekliyor |
| 6. aşamanın devamı | 0.8 | Çalışma anı kaydı | hazır, yayın bekliyor |
| 6. aşamanın sonu | 0.9 | PR özeti, çoklu repo | hazır, yayın bekliyor |
| İlk kararlı sürüm | 1.0 | Temiz bir Windows'ta kurulum denemesi, son düzeltmeler | planlanan |
| Yol takibi | 1.1 | React ve Next.js, Prisma, Drizzle ve Entity Framework, Python, Go ve C# sunucuları; koda yazılmış anahtar uyarısı | planlanan |
| Güvenlik ve test | 1.2 | Python, Go ve C# testleri, olay ve kuyruk bağlantıları, denetlenmeyen veri, paket lisansları, commit öncesi uyarı | planlanan |
| Düzenleme | 1.3 | Taşıma denemesi, büyük dosyayı bölme önerisi, ad değiştirme listesi | planlanan |
| Yeni diller | 1.4 | Java, Kotlin, PHP, Rust | planlanan |
| Yeni ortamlar | 1.5 | JetBrains eklentisi, Linux ve macOS | planlanan |

Bütün maddeler ve nasıl yapılacakları [PLAN.md](PLAN.md) dosyasında.

## Mimari

Masaüstü programı, terminal komutu ve VS Code eklentisi aynı çekirdeği kullanır. VS Code eklentisi, kurulu programın çözümleyicisini arka planda çalıştırır.

```mermaid
flowchart TB
  R[(Kod reposu)] --> core
  subgraph core [Çekirdek]
    direction LR
    S[Tarayıcı ve gizli dosya süzgeci] --> A[Dil çözümleyicileri] --> G[(SQLite bağlantı grafiği)] --> E[Etki motoru]
  end
  core --> D[Masaüstü haritası]
  core --> T[Terminal: fnatlas]
  core --> V[VS Code eklentisi]
```

## Ölçülen hız (0.2.0)

Paketlenmiş programla, i5-1235U ve 8 GB RAM'li bir dizüstünde:

| | LumoraSocial<br>71 dosya | Zelvo<br>278 dosya | Üretilmiş repo<br>2.000 dosya |
|---|---|---|---|
| Açılıştan haritaya, ilk tarama dahil | 1,9 sn | 3,5 sn | 5,7 sn |
| Değişmemiş repoyu yeniden açma | 0,7 sn | 0,9 sn | 2,0 sn |
| Kayıttan haritanın yanmasına, ortanca | 118 ms | 113 ms | 165 ms |
| Kayıttan haritanın yanmasına, %95 | 181 ms | 307 ms | 229 ms |
| Bellek, bütün süreçler | 271 MB | 197 MB* | 917 MB |

\* Ölçüm sırasında bilgisayarın belleği azaldığı için Windows programın bir bölümünü diske taşımıştı; 0.1.0'da aynı repo 376 MB kullanıyordu.

Kayıt süreleri 20 kaydın sonucudur. Sonuçlar bilgisayarın o anki yüküne bağlı: 0.1.0'da 2.000 dosyalık repo, bellek neredeyse doluyken yapılan iki ölçümde 16 ve 23 saniyede tarandı, 5-6 saniyede yeniden açıldı.

0.3.0, belleği neredeyse dolu bir bilgisayarda 0.2.1 ile art arda ölçüldü. Kayıttan yanma ortancası üç repoda da biraz yükseldi (LumoraSocial'da 223'ten 270 ms'ye), açılış süreleri yakın çıktı. Yukarıdaki tablo boş bilgisayarda yapılan son ölçümdür; 0.3.0 için henüz yenilenmedi.

0.4.0'da bir C# projesi (Tidebar, 435 dosya) yoğun bilgisayarda, 0,8 GB boş bellekle ölçüldü: ilk tarama dahil açılış 10,3 sn, yeniden açma 1,5 sn, kayıttan yanmaya ortanca 279 ms, %95 436 ms, bellek 550 MB.

0.6.0, 0,9 GB boş bellekle: Tidebar'da (443 dosya) ilk açılış 9,7 sn, yeniden açma 1,3 sn, kayıttan yanmaya ortanca 139 ms, bellek 725 MB. LumoraSocial'da ilk açılış 4,5 sn, yeniden açma 0,8 sn, ortanca 247 ms, %95 772 ms, bellek 313 MB.

Kare hızı ekranın 60 Hz sınırında kaldı. Kurulum dosyası 117 MB. Hedefler [PLAN.md, bölüm 7](PLAN.md#7-hız-hedefleri)'de.

## Kurulum

Sürüm yayımlanınca kurulum dosyası [Releases](https://github.com/highlvmami/Fnatlas/releases) sayfasında olacak. Dosya imzasız olduğu için Windows ilk açılışta uyarı gösterebilir. Program yeni sürümü açılışta kendisi bulur ve indirir.

Kaynaktan derlemek için Node.js 24 gerekir:

```powershell
git clone https://github.com/highlvmami/Fnatlas
cd Fnatlas
npm install
npm run dist
```

Kurulum dosyası `release` klasöründe oluşur.

| Komut | Ne yapar? |
|---|---|
| `npm test` | Çekirdek testleri |
| `npm run accuracy`, `npm run accuracy:yol` | Bağlantı ve yol takibi doğruluk raporu |
| `node packages/desktop/test/measure.mjs <klasör>` | Bir repoda hız ve bellek ölçümü |

### Terminal komutu

Ayarlar > Terminal komutu > Kur dedikten sonra yeni açtığın terminalde:

| Komut | Ne yapar? |
|---|---|
| `fnatlas risk` | Son commit'ten beri değişenlerin risk özeti |
| `fnatlas risk --base main --fail-on high` | Branch'i `main` ile karşılaştırır, risk yüksekse çıkış kodu 1 olur |
| `fnatlas impact <yer>` | Bu yer değişse nereler etkilenir? |
| `fnatlas without <yer>` | Bu yer silinse neler bozulur? |
| `fnatlas diagram`, `fnatlas diagram --svg` | README için mimari şeması, Mermaid ya da SVG |
| `fnatlas pr`, `fnatlas pr --base main` | PR yorumu olarak yazılacak etki özeti, Markdown |
| `fnatlas compare <a> [b]` | İki branch birleşince çıkacak sorunlar; kesin olan varsa çıkış kodu 1 olur |
| `fnatlas path <yer> <yer>` | İki yer arasındaki en kısa yol |
| `fnatlas api <adres>` | Bir API adresinin düğmeden tabloya yolu; adres yazılmazsa bütün liste |
| `fnatlas table <tablo.sütun>` | Bu tabloyu ya da sütunu okuyan ve yazan yerler |
| `fnatlas alerts` | Korumasız adresler, karşılıksız istekler, döngüde sorgular |
| `fnatlas tests --run` | Yalnızca etkilenen testleri çalıştırır |
| `fnatlas unused`, `fnatlas cycles` | Kullanılmıyor görünen kod, döngüsel içe aktarmalar |
| `fnatlas score`, `fnatlas score --history` | Sağlık puanı ve kırılımı; geçmiş commit'lerin puanları |
| `fnatlas rules` | Mimari kurallara uymayan yerler; kesin ihlal varsa çıkış kodu 1 olur |
| `fnatlas copies`, `fnatlas todos`, `fnatlas packages` | Kopyalanmış kod, TODO'lar, kullanılmayan ve bildirilmemiş npm paketleri |
| `fnatlas together [dosya]` | Hep birlikte değişen dosyalar |
| `fnatlas history <yer>` | Fonksiyonun geçmişi; `--diff` değişen satırları da yazar |
| `fnatlas open` | Bu klasörün haritasını açar |

`<yer>` bir ad, dosya, `dosya#ad` ya da `dosya:satır` olabilir. `--json` çıktıyı betikler için verir.

### GitHub'da PR özeti

Özet yalnızca bu dosyayı eklediğin repoda çalışır: `.github/workflows/fnatlas.yml`. Uygulamadaki Paylaş penceresinden de kopyalayabilirsin.

```yaml
name: Fnatlas
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
          persist-credentials: false
      - uses: highlvmami/Fnatlas@v0.9.0
        with:
          lang: tr
```

`fail-on: high` eklersen riskli PR'da denetim kalır. Çataldan gelen PR'larda özet yorum yerine iş özetine yazılır. GitHub Actions herkese açık repolarda ücretsizdir, özel repolarda aylık bir kullanım sınırı vardır. Action, 0.9.0 yayımlanınca kullanılabilir ve gerçek bir PR'da henüz denenmedi.

### Mimari kurallar

Reponun ana klasörüne `fnatlas.rules.json` ekle:

```json
{
  "rules": [
    {
      "name": "Arayüz veritabanına doğrudan erişemez",
      "from": "src/ui/**",
      "to": ["src/db/**", "package:pg"],
      "except": "src/ui/yonetim/**"
    }
  ]
}
```

`*` klasör sınırını geçmez, `**` geçer. `package:ad` bir npm paketini gösterir. Yalnızca tür kullanan bağlantılar sayılmaz; saymak için kurala `"types": true` ekle.

### VS Code eklentisi

Ayarlar > VS Code eklentisi > Kur. Fonksiyonların üstünde "3 yeri etkiler" gibi bir satır çıkar; basınca liste açılır, **Haritada göster** programı o fonksiyonda açar.

## Bilinen sınırlar

- Çalışma anında kurulan adlar, `eval` ve benzeri dinamik bağlantılar kaçabilir.
- "Testten ulaşılıyor", bir testten oraya bağlantı var demektir; gerçek kapsama ölçümü değildir.
- Testler Vitest, Jest ve `node --test` ile çalıştırılabilir. Python, Go ve C# testleri listelenir ama program çalıştıramaz.
- Yol takibi şimdilik yalnızca Express ile düz HTML/JS'i tanır ve yalnızca kodda yazılı SQL'i okur; ORM desteği yok.
- "Korumasız adres" her zaman "olası"dır: giriş kontrolü başka bir yerde yapılıyor olabilir. "Çağrılmıyor" denen adresi mobil uygulama ya da başka bir servis kullanıyor olabilir.
- Türü yazılmamış JavaScript ve Python'da daha çok bağlantı "olası" kalır ya da kaçar.
- C#'ta üretilen kod ve `#if` koşulları, Go'da derleme etiketleri görülmez.
- Sağlık puanı bir özettir: bir projenin zaman içindeki seyri anlamlıdır, iki farklı projenin puanı karşılaştırılmamalı.
- Mimari kurallar yalnızca doğrudan bağlantıya bakar. Zaman çubuğu seçilmiş en çok 40 noktayı dosya düzeyinde gösterir.
- Yalnızca Windows x64.

Tam liste: [PLAN.md, bölüm 8](PLAN.md#8-yapılamayacak-ya-da-sınırlı-kalacaklar).

## Lisans

[MIT](LICENSE) © 2026 Muhammet Oruçoğlu
