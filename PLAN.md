# Fnatlas: tasarım ve aşama planı

> See what your change touches.

**Durum:** onaylandı. 0.1.0, 0.2.0, 0.2.1, 0.3.0, 0.4.0, 0.5.0, 0.6.0, 0.7.0, 0.8.0 ve 0.9.0 hazır, yayın onayı bekliyor; 6. aşama sürüyor (02.01.2027).

Fnatlas bir kod reposunu gezilebilir, canlı bir 2B haritaya çeviren ücretsiz bir Windows programıdır. Bir dosya kaydedildiğinde değişikliğin dokunduğu yerler haritada yanar; bir düğmeden veritabanı tablosuna kadar giden yol izlenebilir.

## 1. Değişmez kurallar

1. Ücretli ya da kotalı servis, API anahtarı ve yapay zekâ özelliği yok.
2. Kod bilgisayardan çıkmaz. İnternet yalnızca güncelleme kontrolü (H1) ve isteğe bağlı GitHub özelliği (G3) için kullanılır. Telemetri yok.
3. Harita sade ve 2B.
4. Analiz edilen repodaki kod kendiliğinden çalıştırılmaz. B4 ve C4 yalnızca kullanıcı başlatınca çalışır.
5. Kesin bağlantı ile olası bağlantı her yerde ayrı gösterilir.
6. `.env`, anahtar dosyaları ve `.gitignore` kapsamındakiler varsayılan olarak atlanır.
7. Analiz edilen repoya, kullanıcı istemedikçe hiçbir dosya yazılmaz. Fnatlas verisi `%APPDATA%\Fnatlas` altında durur.

## 2. Aşamalar ve bütün maddeler

Her aşama çalışan, test edilmiş ve kurulabilir bir sürümle biter. GitHub'da sürüm yayımlamadan önce ayrıca onay alınır.

| Aşama | Sürüm | Maddeler |
|---|---|---|
| 1. Temel | 0.1.0 | A1, A2, A3, B1, B2, F1, H1, EK1, EK11, EK15, ayarlar iskeleti (H2'nin ilk parçası), logo, banner, README |
| 2. Günlük kullanım | 0.2.0, ardından 0.2.1 | 0.2.0: A4, B3, B4, D1, D2, G1, G2, H2, H3, H4, EK2 (fonksiyonlar). 0.2.1: EK8, EK10, EK12, EK13, EK14, EK16 |
| 3. Yol takibi | 0.3.0 | C1, C2, C3, EK2 (API'ler), EK3, EK5, EK17, EK18, EK19 |
| 4. Diller | 0.4.0 | F2, F5, F3, F4 |
| 5. Geçmiş ve sağlık | 0.5.0 | E1, E2, E3, D3, D4, D5, EK6, EK7 |
| 6. İleri | 0.6.0, ardından 1.0.0 | A5, A6, B5, B6, C4, G3, G4, G5, EK4, EK20 |
| 1.0.0'dan sonra | 1.1.0 | EK9 |

| ID | Özellik | Aşama | Nasıl yapılacak | Durum |
|---|---|---|---|---|
| A1 | Klasör → dosya → fonksiyon haritası | 1 | İç içe kutular; ayrıntı yakınlaştıkça açılır | hazır (0.1.0) |
| A2 | Kod önizleme, VS Code'da satırı açma | 1 | Yan panel, salt okunur; `vscode://file/...:satır` | hazır (0.1.0) |
| A3 | Arama ve haritada oraya uçma | 1 | Adlar arayüz belleğinde taranır, bulanık eşleşme | hazır (0.1.0) |
| A4 | Renk katmanları | 2 | Değişim sıklığı git'ten, karmaşıklık koddan, test durumu bağlantılardan | hazır (0.2.0) |
| A5 | Elle yerleştirme | 6 | Dosya ve klasör kutularının üst kutuya göre konumu saklanır | hazır (0.6.0) |
| A6 | Not ve etiket | 6 | Yerel veritabanında; istenirse dosyaya aktarma | hazır (0.6.0) |
| B1 | Kim kullanıyor, kimi kullanıyor | 1 | Bağlantı grafiğinde iki yönlü sorgu | hazır (0.1.0) |
| B2 | Kaydedince canlı yanma | 1 | Bkz. bölüm 4 | hazır (0.1.0) |
| B3 | Commit öncesi risk özeti | 2 | `git diff` ile değişen fonksiyonlar, etkilenenler, testi olmayanlar | hazır (0.2.0) |
| B4 | Yalnızca etkilenen testler | 2 | Düğmeyle başlar; önce `node --test`, Vitest, Jest | hazır (0.2.0) |
| B5 | "Silsem ne olur?" | 6 | Grafiğin bellekteki kopyasında deneme; dosyaya dokunmaz | hazır (0.6.0) |
| B6 | İki branch'i karşılaştırma | 6 | Dosyalar git nesnelerinden okunur, branch değiştirilmez | hazır (0.6.0) |
| C1 | Düğme → API → servis → tablo | 3 | Bkz. bölüm 5 | hazır (0.3.0) |
| C2 | API adresleri ve kullanıldıkları yerler | 3 | Express rotaları ile `fetch` ve sarmalayıcı çağrıları eşlenir | hazır (0.3.0) |
| C3 | Tabloyu okuyan ve yazan kod | 3 | Koddaki SQL metni ayrıştırılır; veritabanına bağlanılmaz | hazır (0.3.0) |
| C4 | Çalışma anı kaydı | 6 | Kullanıcı başlatır; yalnızca fonksiyon kimliği, sıra, sayı ve süre | hazır (0.8.0) |
| D1 | Kullanılmayan kod ve dosyalar | 2 | Giriş noktalarından ulaşılamayanlar; yalnızca öneri | hazır (0.2.0) |
| D2 | Döngüsel bağımlılıklar | 2 | Güçlü bağlı bileşenler (Tarjan) | hazır (0.2.0) |
| D3 | Kopyalanmış kod | 5 | Sözcük dizisi parmak izleri (winnowing) | hazır (0.5.0) |
| D4 | Mimari kurallar | 5 | Kural dosyası; ihlal haritada ve terminalde | hazır (0.5.0) |
| D5 | Sağlık puanı | 5 | Açık formül; her puanın yanında kırılımı | hazır (0.5.0) |
| E1 | Zaman çubuğu | 5 | Seçilmiş commit'lerden dosya düzeyinde anlık görüntüler | hazır (0.5.0) |
| E2 | Birlikte değişen dosyalar | 5 | Git geçmişinde ortak commit sayısı ve oranı | hazır (0.5.0) |
| E3 | Fonksiyonun geçmişi | 5 | `git log -L`, ad değişimi için imza benzerliği | hazır (0.5.0) |
| F1 | TypeScript/JavaScript | 1 | TypeScript derleyicisi | hazır (0.1.0) |
| F2 | Go | 4 | tree-sitter ve programın kendi bağlantı çözücüsü | hazır |
| F3 | Python | 4 | tree-sitter ve programın kendi bağlantı çözücüsü | hazır |
| F4 | C# | 4 | tree-sitter ve programın kendi bağlantı çözücüsü; proje dosyası çalıştırılmadan | hazır |
| F5 | Svelte ve Vue | 4 | Bileşeni satırları kaymadan TypeScript'e eşleme | hazır |
| G1 | VS Code eklentisi | 2 | Fonksiyon üstünde etki sayısı; "haritada göster" | hazır (0.2.0) |
| G2 | `fnatlas` terminal komutu | 2 | Aynı çekirdek; programla birlikte kurulur | hazır (0.2.0) |
| G3 | PR'a etki özeti | 6 | GitHub Action; yalnızca elle eklenen repoda | hazır (0.9.0), GitHub'da denenmedi |
| G4 | Görsel ya da tek HTML paylaşımı | 6 | Harita PNG ya da HTML, şema SVG; kaynak kod sorusu varsayılan "hayır" | hazır (0.7.0) |
| G5 | Çoklu repo | 6 | Repo en üst kutu olur; paket adları ve API adresleriyle bağlanır | hazır (0.9.0) |
| H1 | Sürüm kontrolü ve güncelleme | 1 | electron-updater ve GitHub Releases; erişilemiyorsa uyarı | hazır (0.1.0) |
| H2 | Tema ve ayrıntılı ayarlar | 2 | Ayarlarda arama; iskelet ve açık/koyu tema 1. aşamada | hazır (0.2.0) |
| H3 | Türkçe ve İngilizce arayüz | 2 | Metinler 1. aşamadan itibaren çeviri dosyasında tutulur | hazır (0.2.0) |
| H4 | Klavyeyle gezinme | 2 | Kutular arası oklar, içeri/dışarı, komut paleti | hazır (0.2.0) |

Toplam 38 madde: 7 + 10 + 3 + 4 + 6 + 8.

### Ek özellikler

| ID | Özellik | Aşama | Nasıl yapılacak | Durum |
|---|---|---|---|---|
| EK1 | Etki geçmişi | 1 | Her kaydın etki sonucu yerelde saklanır; seçilince haritada yeniden yanar | hazır (0.1.0) |
| EK2 | Kırılan sözleşme uyarısı | 2 ve 3 | Eski ve yeni imza (3. aşamada API adresi ve yöntemi) karşılaştırılır; eski hâliyle çağıranlar ayrı renk ve simgeyle gösterilir | fonksiyonlar hazır (0.2.0), API'ler hazır (0.3.0) |
| EK3 | Korumasız adres kontrolü | 3 | Giriş kontrolü ara katmanından geçmeden tabloya yazan rotalar; sonuç her zaman "olası" | hazır (0.3.0) |
| EK4 | Rehberli tur | 6 | Haritada sıralı duraklar ve notlar; G4'ün HTML çıktısına da girer | hazır (0.6.0), HTML çıktısı 0.7.0 |
| EK5 | Ortam değişkeni haritası | 3 | `process.env.X` gibi kullanımlar koddan okunur; yalnızca adlar, `.env` açılmaz | hazır (0.3.0) |
| EK6 | npm paket haritası | 5 | `package.json` ile içe aktarmalar karşılaştırılır; hiç kullanılmayan "olası" | hazır (0.5.0) |
| EK7 | TODO ve FIXME | 5 | Yorumlardan toplanır, haritada katman olarak açılır | hazır (0.5.0) |
| EK8 | Kaldığın yerden devam | 2 | Son bakılan yerler, kamera konumu ve commit'lenmemiş değişiklikler | hazır (0.2.1) |
| EK9 | React ve Next.js için yol takibi | 1.1.0 | JSX olayları, `app/api` rotaları ve sunucu eylemleri C1'e eklenir | planlanan |
| EK10 | Hatadan haritaya | 2 | Yapıştırılan hata çıktısındaki dosya ve satırlar fonksiyonlara eşlenir, sırayla yanar | hazır (0.2.1) |
| EK11 | İki yer arasındaki yol | 1 | Grafikte en kısa yol; kesin yol varsa önce o, yol yoksa açıkça söylenir | hazır (0.1.0) |
| EK12 | Mini pencere | 2 | Üstte kalan küçük pencere; yalnızca son kaydın etkisi | hazır (0.2.1) |
| EK13 | Kontrol listesi | 2 | Etkilenen yerler işaretlenebilir liste olur | hazır (0.2.1) |
| EK14 | Odak görünümü | 2 | Seçilenin 1-3 adım çevresi kalır, gerisi silikleşir | hazır (0.2.1) |
| EK15 | "Neden bağlı?" | 1 | Bağlantının kanıt satırı ve kesin/olası gerekçesi | hazır (0.1.0) |
| EK16 | Bağlantı düzeltme | 2 | Elle gizlenen ve eklenen bağlantılar yerelde saklanır, "elle" diye işaretlenir | hazır (0.2.1) |
| EK17 | Sütun etkisi | 3 | C1'in tersi: tablo ya da sütundan koda, API'ye ve düğmeye; `SELECT *` "olası" | hazır (0.3.0) |
| EK18 | Döngüde sorgu | 3 | Döngü içinden doğrudan ya da dolaylı veritabanı çağrısı; dolaylı olanlar "olası" | hazır (0.3.0) |
| EK19 | Karşılığı olmayan istek | 3 | Sunucuda bulunmayan adresler ve arayüzden hiç çağrılmayan rotalar | hazır (0.3.0) |
| EK20 | README şeması | 6 | Klasör düzeyinde mimari şeması; SVG ya da Mermaid | hazır (0.7.0) |

### 1.0.0'dan sonrası

1.1'den başlayarak bu sırayla yapılacak. Kurallar aynı kalır: ücretli servis ve yapay zekâ yok, repodaki kod kendiliğinden çalıştırılmaz. Sınırları 8. bölümde.

| ID | Özellik | Sürüm | Nasıl yapılacak | Durum |
|---|---|---|---|---|
| J1 | ORM'lerde tablo okuyan ve yazan kod | 1.1.0 | Prisma, Drizzle ve Entity Framework; şema dosyası ve çağrı adları okunur, C3 ve EK17'nin tablolarına eklenir | planlanan |
| J2 | Python, Go ve C# sunucularında yol takibi | 1.1.0 | Önce FastAPI, Flask, Django; Go `net/http`, Gin, Chi; ASP.NET Core. Rota ve SQL olguları var olan akış katmanına verilir | planlanan |
| M1 | Koda yazılmış şifre ve anahtar uyarısı | 1.1.0 | Bilinen anahtar biçimleri ve rastgelelik ölçüsü; yalnızca dosya ve satır yazılır, değer hiçbir yerde gösterilmez ve saklanmaz | planlanan |
| J3 | WebSocket, olay ve kuyruk bağlantıları | 1.2.0 | Aynı adla gönderilen ve dinlenen olaylar eşlenir; adı değişkenden gelen "olası" | planlanan |
| K1 | Python, Go ve C#'ta etkilenen testler | 1.2.0 | pytest, `go test`, `dotnet test`; B4 gibi yalnızca düğmeyle çalışır | planlanan |
| M2 | Denetlenmeden SQL'e ya da dosyaya ulaşan veri | 1.2.0 | İstekten gelen değer, bağlantı grafiği üzerinde izlenir; sonuç her zaman "olası" | planlanan |
| M3 | Paket lisansları | 1.2.0 | Kurulu paketlerin kendi dosyalarından okunur, internete çıkılmaz | planlanan |
| N1 | Commit öncesi risk uyarısı | 1.2.0 | Yalnızca istenen repoda kurulan `pre-commit` kancası; `fnatlas risk --staged` çalıştırır, istenirse durdurur | planlanan |
| L1 | Taşıma denemesi | 1.3.0 | Kutu başka klasöre sürüklenir, bozulacak içe aktarmalar listelenir; dosyaya dokunulmaz | planlanan |
| L2 | Büyük dosyayı bölme önerisi | 1.3.0 | Dosya içi bağlantılardan, aralarında en az bağ olan kümeler | planlanan |
| L3 | Ad değiştirme listesi | 1.3.0 | Adın geçtiği bütün satırlar, kesin ve olası ayrı; ad kendiliğinden değiştirilmez | planlanan |
| N3 | Java, Kotlin, PHP ve Rust | 1.4.0 | tree-sitter ve kendi bağlantı çözücümüz; her dilin ayrı doğruluk test seti | planlanan |
| N4 | JetBrains eklentisi | 1.5.0 | G1'in kullandığı yerel bağlantı üzerinden; ayrı bir Kotlin projesi | planlanan |
| N5 | Linux ve macOS sürümü | 1.5.0 | AppImage ve dmg; yol, izleme ve terminal kurulumu uyarlanır | planlanan |

Toplam 38 madde, 20 ek özellik ve 1.0.0 sonrası için 14 madde.

### Her aşamanın bitme ölçütü

- **1:** Gerçek bir repo açılır, haritada gezilir, kaydedilen değişikliğin etkisi yanar. Doğruluk ve hız raporu yazılır. Kurulum ve bir sürümden diğerine güncelleme denenir.
- **2:** Bir commit'in risk özeti hem programda hem terminalde aynı sonucu verir. Yalnızca etkilenen testler çalışır.
- **3:** Gerçek bir projede en az 10 düğmenin tabloya kadar yolu elle doğrulanır.
- **4:** Her dil kendi test setiyle ölçülür; hedefi tutmayan dil README'de "deneysel" yazılır.
- **5:** Sağlık puanı aynı commit için her çalıştırmada aynı çıkar.
- **6:** 1.0.0'dan önce temiz bir Windows'ta kurulum denenir.

## 3. Teknoloji seçimleri

| Konu | Seçim | Neden |
|---|---|---|
| Kabuk | Electron 45, `sandbox` ve `contextIsolation` açık, `nodeIntegration` kapalı | WebGL, VS Code eklentisiyle ortak dil ve hazır güncelleme altyapısı |
| Dil | TypeScript, strict | Çekirdek, arayüz, terminal ve eklenti aynı dilde |
| TS/JS analizi | **TypeScript 7.1 API**, arkasında değiştirilebilir bir katman ve yedek olarak 6.0 | Aşağıdaki ölçüm |
| Diğer diller | tree-sitter (WASM), üstüne programın kendi bağlantı çözücüsü | Go, Python ya da .NET kurulu olmasa da aynı sonuç çıkar; türü bilinmeyen çağrı "olası" kalır |
| Veri | SQLite, Node'un yerleşik `node:sqlite` modülü | Electron'la geliyor, ayrı derlenen parça gerekmiyor. Önbelleği ve etki geçmişini tutar |
| Harita | Kendi WebGL2 çizicimiz, üstünde 2B yazı katmanı (planda PixiJS vardı) | Yalnızca kutu ve çizgi çiziliyor; ek kütüphane gerekmedi |
| Yerleşim | Kendi iç içe kutu yerleşimimiz | Aynı repo her açılışta aynı görünür. Bir kutu büyüyünce komşuları kayabilir |
| Dosya izleme | Node'un `fs.watch` özelliği, alt klasörlerle (planda `@parcel/watcher` vardı) | Windows'ta yerel olaylarla çalışıyor; ayrı derlenen parça gerekmiyor |
| Paketleme | electron-builder (NSIS) ve electron-updater | Kurulum ve GitHub Releases güncellemesi |
| Test | Vitest ve gerçek programı süren kendi betiklerimiz | Çekirdek, uçtan uca, güncelleme ve hız denemeleri |
| Lisans | MIT | Kullanılan bütün parçalar izin verici lisanslı |

### TypeScript 7.1 neden?

7.1, 17.12.2026'da çıktı ve derleyici API'sini geri getirdi. İki sürüm aynı bilgisayarda (i5-1235U, 8 GB RAM), aynı dosyalarda, küçük bir deneme betiğiyle ölçüldü:

| Repo | Dosya / çağrı | İlk tarama, 6.0 | İlk tarama, 7.1 | Tek dosya değişince, 6.0 (ortanca) | Tek dosya değişince, 7.1 (ortanca) |
|---|---|---|---|---|---|
| LumoraSocial | 58 / 4.817 | 1,3 sn | 0,4 sn | 49 ms | 6 ms |
| Zelvo | 211 / 15.460 | 4,1 sn | 2,2 sn | 318 ms | 19 ms |
| PackWhisper | 133 / 35.815 | 4,7 sn | 1,6 sn | 164 ms | 9 ms |

- İlk iki repoda iki sürüm aynı sayıda bağlantı çözdü. PackWhisper'da 35.815 çağrının 68'inde sayılar farklı çıktı; nedeni 1. aşamada incelenecek.
- "Tek dosya değişince" sütunları 6.0 için 20, 7.1 için 12 denemenin ortancasıdır.
- Bu sayılar yalnızca derleyicinin payıdır. Veritabanı, dosya izleme ve çizim dahil değildir.
- **Riski:** API çok yeni. Bu yüzden derleyici ayrı bir katmanın arkasında durur ve aynı test seti iki sürümde de çalıştırılır.

## 4. Mimari

```mermaid
flowchart LR
  subgraph Kabuklar
    D[Masaüstü]
    T[Terminal: fnatlas]
    V[VS Code eklentisi]
  end
  subgraph Çekirdek["Çekirdek (arayüzden bağımsız paket)"]
    S[Dosya tarayıcı ve gizli dosya süzgeci]
    A[Dil çözümleyicileri]
    G[(SQLite bağlantı grafiği)]
    E[Etki motoru]
    S --> A --> G --> E
  end
  D --> Çekirdek
  T --> Çekirdek
  V --> Çekirdek
```

```
packages/core      tarama, dil çözümleyicileri, grafik, etki motoru
packages/desktop   Electron: ana süreç, analiz süreci, arayüz
packages/cli       fnatlas komutu
packages/vscode    VS Code eklentisi
fixtures/          elle doğrulanmış doğruluk projeleri
```

- **Süreçler:** Analiz ayrı bir süreçte (Electron `utilityProcess`) çalışır; arayüz yalnızca hazır sonucu alır ve donmaz. Arayüzün dosya sistemine erişimi yoktur, sınırlı ve doğrulanmış bir köprüyle konuşur.
- **Veri modeli:** Düğüm (klasör, dosya, fonksiyon, sınıf, rota, tablo, arayüz öğesi) ve bağlantı (çağırır, içe aktarır, okur, yazar, istek atar, dinler). Her bağlantı kanıtını (dosya ve satır), güven türünü ve gerekçesini taşır.
- **Artımlı güncelleme:** Dosyanın içerik özeti değişmediyse yeniden hesaplanmaz. Değişen dosyanın bağlantıları ve dışa açtığı adlar değiştiyse ona bağlı dosyalar yenilenir.

### Canlı yanma (B2)

1. Kayıt algılanır, art arda gelen olaylar kısa süre birleştirilir.
2. Dosyanın eski ve yeni hâli fonksiyon fonksiyon karşılaştırılır. Yalnızca boşluk ya da yorum değiştiyse hiçbir şey yanmaz.
3. Değişen fonksiyonlardan geriye doğru, onları kullananlar bulunur.
4. Değişen yer en parlak, doğrudan kullananlar parlak, dolaylı olanlar uzaklaştıkça soluk yanar. Kesin yollar düz, olası yollar kesikli çizgiyle gösterilir.
5. Yan panelde sayı ve liste çıkar: "3 fonksiyon değişti, 12 yer etkileniyor (9 kesin, 3 olası)".

### Okunaklı harita

- Uzakta yalnızca klasörler ve aralarındaki birleştirilmiş kalın bağlantılar görünür. Yaklaştıkça önce dosyalar, sonra fonksiyonlar açılır.
- Bağlantıların tümü birden çizilmez. Varsayılan olarak seçili ya da yanan yerin bağlantıları görünür.
- Renk tek başına anlam taşımaz; çizgi biçimi ve simge de kullanılır.

### Kesin ve olası

- **Kesin:** Derleyicinin ya da dil aracının tek bir hedefe çözdüğü bağlantı; ya da adresi ve yöntemi tek bir rotayla eşleşen istek.
- **Olası:** Ad benzerliği, birden çok aday, çalışma anında kurulan ad, adres ya da SQL.
- Çözülemeyen çağrılar gizlenmez; dosya başına "çözülemeyen" sayısı gösterilir.

### Güvenlik

- Git yalnızca okuma komutlarıyla ve repodaki ayarların program başlatmasını engelleyen seçeneklerle çağrılır (`core.fsmonitor`, harici diff ve textconv kapalı).
- Repodaki derleyici eklentileri, derleme betikleri ve paket betikleri yüklenmez.
- Git'e eklenmiş olsa bile `.env*`, `*.pem`, `*.key`, `*.pfx`, `id_rsa*` ve benzerleri atlanır; adları görünebilir, içerikleri okunmaz.

## 5. Yol takibi (C1)

İlk hedef Express ile düz HTML/JS:

1. **Düğme:** HTML öğeleri ve `addEventListener` çağrıları. Öğe, seçici ve oluşturulduğu yer üzerinden eşlenir.
2. **İstek:** `fetch` ve onu saran yardımcı fonksiyonlar. `api('/posts')` gibi çağrılarda sarmalayıcının eklediği ön ek hesaba katılır.
3. **Rota:** `app.use('/api/posts', router)` ile `router.post('/')` birleştirilir; ara katmanlar yolda gösterilir.
4. **Servis:** Rotadan sonra normal çağrı grafiği.
5. **Tablo:** SQL metinlerinden tablo adı ve okuma/yazma ayrımı.

İlk deneme projesinde ham bir sayımla 121 rota tanımı, 24 `app.use` kaydı, 87 olay dinleyicisi ve 212 SQL hazırlama çağrısı var; metni parçadan kurulan en az 5 SQL görüldü. Son grup "olası" kalacak.

**0.3.0 sonucu:** LumoraSocial'da 122 rota, 135 istek ve 33 tablo bulundu; dışarı giden istekler dışında sunucuda karşılığı bulunamayan istek çıkmadı. 7 adres korumasız göründü; hepsi kayıt, çıkış, şifre sıfırlama, sosyal giriş ve e-posta doğrulama gibi herkese açık adresler. 3 adresi arayüz hiç çağırmıyor, kod aranarak doğrulandı.

## 6. Doğruluk ölçümü

- **Test seti:** `fixtures/` altında küçük projeler. Her birinin beklenen bağlantıları kod okunarak elle yazılır; Fnatlas'ın çıktısından üretilmez.
- **1. aşama kapsamı:** En az 12 proje ve 250 bağlantı. Yeniden dışa aktarma, sınıf ve miras, geri çağırma, dinamik `import`, aynı adlı fonksiyonlar, CommonJS, JSX, olay dinleyicileri ve bilerek konmuş tuzaklar.
- **Ölçü:** Doğru, kaçırılan ve yanlış sayısı; "kesin" ve "olası" için ayrı ayrı.
- **Gerçek proje örneği:** LumoraSocial'dan rastgele 100 bağlantı elle kontrol edilir. Bu repo yalnızca okunur, programı çalıştırılmaz.
- **Kural:** Rapor her sürümde README'ye yazılır. Doğruluk düşerse test başarısız olur.

| Ölçü (TS/JS) | Hedef |
|---|---|
| "Kesin" denenlerin doğru olma oranı | en az %99 |
| "Olası" denenlerin doğru olma oranı | en az %70 |
| Var olan bağlantılardan bulunanlar (kesin + olası) | en az %90 |

**0.1.0 sonucu:** 12 projedeki 284 bağlantının 283'ü bulundu (%99,6). Kesin 271/271, olası 12/12 doğru. Kaçan tek bağlantı `eval` çağrısı. Bir bağlantı (`users.ts#describe -> shared/index.ts#Names`) ilk ölçümden sonra listeye eklendi; ilk yazımda unutulmuştu.

**0.2.0 sonucu:** Aynı test seti, aynı sonuç: 283/284. Kırılan çağrı uyarısı LumoraSocial, Zelvo ve PackWhisper'ın son 1, 5, 15 ve 40 commit'inde denendi, yanlış alarm çıkmadı. Kullanılmayan kod önerisi LumoraSocial'da 2, Zelvo'da 5 yer verdi; adı geçen fonksiyonlar gerçekten kullanılmıyor, dosyalar elle çalıştırılan betikler.

**0.3.0 sonucu:** 13 projede 361/362 (kesin 349/349, olası 12/12). Yol takibi için `fixtures/yol` eklendi: adres, istek, düğme, tablo ve uyarılardan oluşan 54 satırın 54'ü bulundu, yanlış çıkmadı. Bir düğme ("Hızlı sabitle") gerçek projede kaçtığı görülünce örneğe sonradan eklendi.

LumoraSocial örneğinde rastgele 55 kesin bağlantının hepsi, 45 olası bağlantının 41'i doğru. Yanlış dördü aynı yerden: `getProvider` bir nesneyi seçip döndürüyor, program o nesnenin yöntemlerini de çağrılıyor sayıyor. Olası kuralları daha önce bu repoya bakılarak düzeltildiği için sonuç iyimser olabilir.

**Diğer dillerin hedefi (4. aşama):** Yukarıdaki tablo aynen geçerli. Ek olarak, dilin kendi aracıyla karşılaştırma yapılabilen gerçek projelerde bağlantıların en az %90'ı bulunmalı ve "kesin" denenlerin en çok %1'i yanlış olmalı. Tutmayan dil README'de "deneysel" yazılır.

**0.4.0 sonucu:** 18 projede 612/613 (kesin 584/584, olası 28/28). Dil dil: Python 64/64, Go 59/59, C# 74/74, Vue 29/29, Svelte 25/25. Python ve C# örneklerinde ilk ölçümde çıkan 3 kaçak ve 3 yanlış, program düzeltilerek kapatıldı.

Gerçek projelerde:

| Dil | Neyle karşılaştırıldı | Sonuç |
|---|---|---|
| C# | Roslyn, üç projede 25.900 bağlantı | %98,9'u bulundu (25.624); "kesin" denenlerin 75'i derleyicinin listesinde yok (yaklaşık %0,3). Tidebar'daki 51'inin çoğu `#if DEBUG` kodu ve bölünmüş sınıflar, yani gerçekte doğru |
| Python | Jedi, bir projede 1.334 bağlantı | %99,3'ü bulundu; Jedi'nin vermediği "kesin" bağlantılardan rastgele 16'sına bakıldı, hepsi doğru |
| Go | Go kurulu olmadığı için elle, bir projede rastgele 44 bağlantı | 44'ü de doğru; kaçırılan oranı ölçülmedi |
| Svelte | Elle, bir projede | Şablondaki bağlantılar tutuyor; sayı çıkarılmadı |
| Vue | Gerçek proje bulunmadığı için denenmedi | Yalnızca örnek proje |

Kurallar düzeltilirken aynı projelere bakıldığı için bu sayılar başka projelere göre iyimser olabilir. Bütün diller hedefi tuttu, hiçbiri "deneysel" değil.

**Plandan sapma:** gopls, Pyright ve Roslyn yerine üç dil için ortak bir çözücü yazıldı. Dilin kendi aracı bilgisayarda kurulu olmayı ya da kurulum dosyasını yüzlerce MB büyütmeyi gerektiriyordu. Karşılığında çözücünün tanımadığı ender söz dizimlerinde bağlantı kaçabilir.

### Geçmiş ve sağlık (0.5.0)

- **Sağlık puanı:** Puan yalnızca koddan hesaplanır, tarihe bağlı bir ölçü girmez. Kayıp = ağırlık × min(1, oran / tam kayıp oranı); puan = 100 − kayıplar.

| Başlık | Ağırlık | Oran | Tam kayıp |
|---|---|---|---|
| Karmaşık fonksiyonlar | 30 | Karar noktası 15 ve üstü fonksiyonlardaki satırlar / bütün fonksiyon satırları | %30 |
| Testten ulaşılamayan | 20 | Hiçbir testten bağlantı bulunmayan fonksiyonlar / bütün fonksiyonlar | %100 |
| Kopyalanmış kod | 20 | Yinelenen satırlar (ilk yer hariç) / bütün satırlar | %20 |
| Döngüsel içe aktarma | 15 | Döngüdeki dosyalar / bütün dosyalar | %25 |
| Çok uzun dosyalar | 15 | 600 satırı aşan dosyalardaki satırlar / bütün satırlar | %60 |

  Ağırlıklar bir tercihtir, ölçülmüş bir gerçek değildir. Geçmiş commit'ler her zaman temiz bir kopyadan hesaplanır; kurulu paketler ve kaydedilmemiş değişiklikler sonucu etkilemez. LumoraSocial (61) ve Tidebar'da (88) canlı puan ile son commit'in puanı aynı çıktı.
- **Kopya kod:** LumoraSocial'da bulunan 11 parçanın hepsine, Tidebar'da 31 parçanın 8'ine elle bakıldı: 19 örneğin 17'si gerçek kopya, 2'si birbirine benzeyen satırlardan oluşan liste. Kaçırılan kopyaların oranı ölçülmedi. Aranan en küçük parça 50 sözcük ve 6 satırdır.
- **Fonksiyonun geçmişi:** Satır kayması, ad değişimi ve başka dosyaya taşıma testle doğrulandı. Taşıma tahmini her zaman "olası" gösterilir.

### Harita üzerinde çalışma (0.6.0)

- **Silsem ne olur? (B5):** Seçilen yer ve içindekiler bellekteki grafikten çıkarılmış sayılır. Dışarıdan kullananlar satırıyla listelenir; başka kullananı kalmayan tanımlar zincirin sonuna kadar bulunur ve hep "olası" gösterilir.
- **Branch karşılaştırma (B6):** İki branch'in dosyaları git nesnelerinden geçici bir klasöre okunur, ayrı bir süreçte çözümlenir ve klasör silinir. Her branch ortak ataya göre değerlendirilir, sonra dört soru sorulur: birinin sildiğini öbürü kullanıyor mu, birinin değiştirdiği tanıma öbüründeki çağrı uyuyor mu, ikisi aynı yeri farklı mı değiştirmiş, birinin değişen kodu öbürünün değiştirdiğini kullanıyor mu? Sonuncusu yalnızca "göz at" listesidir.
- **Yerleşim (A5):** Taşınan kutu yerinde durur, üstüne denk gelen öbür kutular aşağı kayar. Kutular hiçbir zaman üst üste binmez.
- **Notlar ve turlar (A6, EK4):** Programın veri klasöründe saklanır, repoya yazılmaz. İstenirse tek bir JSON dosyasına aktarılır ve başka bilgisayarda geri alınır.

### Paylaşma (0.7.0)

- **Tek HTML (G4):** Haritayı çizen kod ve veriler tek dosyaya yazılır. Sayfanın içerik politikası dışarıdan hiçbir şey yüklemesine ve hiçbir yere bağlanmasına izin vermez. Varsayılan olarak yalnızca dosya, klasör ve fonksiyon adları, satır numaraları ve bağlantılar girer; kaynak kod ile notlar ayrı ayrı sorulur. Bilgisayardaki tam yol, SQL metni ve istek adresleri hiç girmez.
- **Görsel:** Ekrandaki yer ya da bütün harita, iki kat çözünürlükte PNG.
- **README şeması (EK20):** En kalabalık klasör, 12 kutu sınırına kadar alt klasörlerine açılır. Aynı kod her zaman aynı şemayı verir. 24'ten fazla bağlantı varsa zayıf olanlar çizilmez ve sayıları şemaya yazılır.

### Çalışma kaydı (0.8.0)

- **Başlatma (C4):** Yalnızca düğmeyle. Seçenekler: package.json'daki bir betik, haritada seçili dosya ya da bu bilgisayardaki bir sayfa. Serbest komut ve uzak adres kabul edilmez.
- **Toplama:** Programın kaynağı değiştirilmez. Node programına küçük bir kaydedici eklenir ve V8'in çalışma sayaçları 60 ms'de bir okunur. Sayfa, boş profilli bir Edge ya da Chrome penceresinde açılır ve sayaçlar 120 ms'de bir okunur; profil kayıt bitince silinir.
- **Ne kaydedilir:** Fonksiyonun yeri, kaç kez çalıştığı, hangi adımda çalıştığı ve tahmini süresi. Sayaçlar değişken değeri vermediği için değerler hiç okunmaz; adres parametreleri de saklanmaz. Programın çıktısı ekranda görünür ama saklanmaz.
- **Haritaya bağlama:** TypeScript ve derlenmiş dosyalar kaynak haritasıyla asıl satıra götürülür. Tarayıcıdaki betik, içeriği repodaki dosyayla aynıysa bağlanır.
- **Ne işe yarar:** Oynatmanın yanında iki liste verir: çalıştığı görülen "olası" bağlantılar ve kod analizinin bulamadığı gerçek çağrılar. Haritadaki "kesin" ve "olası" işaretleri kendiliğinden değişmez.

### PR özeti ve çoklu repo (0.9.0)

- **PR özeti (G3):** Repoya elle eklenen bir GitHub Action. PR'ın taban commit'iyle farkını `fnatlas pr` çıkarır, sonuç PR'da tek bir yoruma yazılır ve sonraki gönderimlerde o yorum güncellenir. Repodaki kod çalıştırılmaz. Kod adları yorumda yalnızca kod biçiminde yazılır, böylece bağlantı ya da bahsetme oluşturamaz. Çataldan gelen PR'da GitHub yorum izni vermez; özet o zaman yalnızca iş özetinde görünür.
- **Çoklu repo (G5):** Açık haritaya repo eklenir ve çıkarılır, en son açılanlarda birlikte durur. Her repo kendi `.gitignore` kurallarıyla okunur; seçilmeyen komşu klasörler girmez. Repolar arası bağ iki yoldan kurulur: package.json'daki ad ve istek adresinin sunucudaki rotayla eşleşmesi. Etki, commit riski ve arama bütün repolarda birlikte çalışır.

## 7. Hız hedefleri

Ölçüm bilgisayarı: i5-1235U, 8 GB RAM, Intel UHD, 1920×1080, 60 Hz. Gerçek ölçümler her sürümde bu tabloya eklenir.

| Ölçü | Küçük (~60 dosya) | Orta (~200 dosya) | Büyük (2.000 dosya, üretilmiş) | Gerçek, 0.1.0 (küçük / orta / büyük) | Gerçek, 0.2.0 |
|---|---|---|---|---|---|
| İlk tarama | ≤ 3 sn | ≤ 7 sn | ≤ 60 sn | 1,9 / 3,3 / 7,6 sn (pencere dahil) | 1,9 / 3,5 / 5,7 sn |
| Değişmemiş repoyu yeniden açma | ≤ 1 sn | ≤ 1,5 sn | ≤ 4 sn | 0,9 / 1,4 / 2,3 sn | 0,7 / 0,9 / 2,0 sn |
| Kayıttan haritanın yanmasına, ortanca | ≤ 250 ms | ≤ 300 ms | ≤ 700 ms | 111 / 186 / 163 ms | 118 / 113 / 165 ms |
| Kayıttan haritanın yanmasına, %95 | ≤ 500 ms | ≤ 700 ms | ≤ 1,5 sn | 202 / 407 / 493 ms | 181 / 307 / 229 ms |
| Bellek, bütün süreçler | ≤ 450 MB | ≤ 600 MB | ≤ 1,2 GB | 267 / 376 / 779 MB | 271 / 197* / 917 MB |
| Gezinirken kare hızı, ortanca | 60 | 60 | ≥ 45 | 60 / 60 / 60 | 60 / 60 / 60 |

\* Bellek azken ölçüldü; Windows programın bir bölümünü diske taşımıştı, gerçek kullanım daha yüksektir.

**0.4.0, C# (Tidebar, 435 dosya):** Yoğun bilgisayarda, 0,8 GB boş bellekle ilk tarama dahil açılış 10,3 sn, yeniden açma 1,5 sn, kayıt ortancası 279 ms, %95 436 ms, bellek 550 MB, 60 kare/sn. İlk tarama "orta" hedefini (~200 dosya, 7 sn) aştı; dosya sayısı iki katı. Diğer repolar 0.4.0 ile yeniden ölçülmedi.

Ayrıca açılıştan pencereye en çok 2,5 sn, kurulum dosyası en çok 150 MB. Gerçek: pencere 0,4-0,7 sn (yoğun bilgisayarda 1,3 sn), kurulum dosyası 116 MB.

Ölçümler 30.12.2026'da paketlenmiş programla yapıldı: LumoraSocial (71 dosya), Zelvo (278 dosya) ve üretilmiş 2.000 dosya. Bütün hedefler tuttu. Aynı gün bilgisayarın belleği neredeyse doluyken yapılan iki büyük repo ölçümünde yeniden açma 5,0 ve 5,9 saniye, bir ölçümde %95 kayıt süresi 1.542 ms çıktı; yani yoğun bilgisayarda büyük repo hedefi aşılabiliyor.

0.2.1, 0.2.0 ile aynı gün ve art arda ölçüldü. Bilgisayar yoğundu; aynı 0.2.0 paketi sabahki ölçümden 2-3 kat yavaş çıktı ve iki sürüm de bazı hedefleri aştı. Bu yüzden sayılar hedefle değil birbiriyle karşılaştırılmalı: 0.2.1 daha yavaş değil.

| Yoğun bilgisayarda (0.2.0 → 0.2.1) | Orta (Zelvo) | Büyük (2.000 dosya) |
|---|---|---|
| İlk açılış | 11,7 → 10,3 sn | 39,1 → 19,5 sn |
| Yeniden açma | 2,4 → 2,2 sn | 5,3 → 5,2 sn |
| Kayıttan yanmaya, ortanca | 362 → 277 ms | 792 → 425 ms |
| Kayıttan yanmaya, %95 | 2.308 → 1.589 ms | 1.468 → 676 ms |

LumoraSocial'da son 0.2.1 paketi: ilk açılış 2,8 sn, yeniden açma 1,2 sn, ortanca 174 ms, %95 308 ms, 252 MB, 60 kare/sn. Yeniden açma hedefi (1 sn) bu ölçümde aşıldı.

0.3.0, 0.2.1 ile art arda ölçüldü. Boş bellek 50-700 MB arasındaydı; iki sürüm de hedeflerin çoğunu aştı, bu yüzden sayılar yalnızca birbiriyle karşılaştırılabilir. Boş bir bilgisayarda yeniden ölçülmesi gerekiyor. Bellek kullanımı bu koşulda güvenilir ölçülemedi.

| Belleği dolu bilgisayarda (0.2.1 → 0.3.0) | Küçük (LumoraSocial) | Orta (Zelvo)* | Büyük (2.000 dosya) |
|---|---|---|---|
| İlk açılış | 8,7 → 7,2 sn | 9,6-10,4 → 9,3 sn | 18,4 → 18,7 sn |
| Yeniden açma | 2,4 → 2,5 sn | 2,2-2,3 → 2,3 sn | 4,8 → 5,6 sn |
| Kayıttan yanmaya, ortanca | 223 → 270 ms | 264-340 → 409 ms | 503 → 521 ms |
| Kayıttan yanmaya, %95 | 932 → 801 ms | 1.227-1.568 → 1.499 ms | 2.108 → 994 ms |

\* 0.2.1 iki kez ölçüldü. Express projesinde kayıttaki hesap 66 ms'den 108 ms'ye çıktı; bunun bir bölümü yolların yeniden birleştirilmesi olabilir. Kare hızı 60'ta kaldı.

0.5.0, 0,7 GB boş bellekle ölçüldü; LumoraSocial ölçümü sırasında başka işler de sürüyordu:

| 0.5.0 | LumoraSocial (71 dosya) | Tidebar (435 dosya) |
|---|---|---|
| İlk açılış | 3,5 sn | 14,0 sn |
| Yeniden açma | 1,0 sn | 1,1 sn |
| Kayıttan yanmaya, ortanca | 401 ms | 142 ms |
| Kayıttan yanmaya, %95 | 1.815 ms | 243 ms |
| Bellek | 213 MB | 731 MB |

LumoraSocial'daki kayıt süresi 0.2.1'deki 174 ms'den uzun; yükten mi yeni koddan mı geldiği ayrılmadı, boş bilgisayarda yeniden ölçülmesi gerekiyor. Tidebar'da ilk açılış 0.4.0'daki 10,3 sn'den 14,0 sn'ye, bellek 550 MB'tan 731 MB'a çıktı. 10 commit'in puanı Fnatlas'ın kendi reposunda 39 sn'de hesaplandı; ayrı süreçte çalıştığı için harita beklemez.

0.6.0, 0,9 GB boş bellekle ölçüldü:

| 0.6.0 | LumoraSocial (71 dosya) | Tidebar (443 dosya) |
|---|---|---|
| İlk açılış | 4,5 sn | 9,7 sn |
| Yeniden açma | 0,8 sn | 1,3 sn |
| Kayıttan yanmaya, ortanca | 247 ms | 139 ms |
| Kayıttan yanmaya, %95 | 772 ms | 190 ms |
| Bellek | 313 MB | 725 MB |

0.9.0, LumoraSocial'da 0.6.0 ile art arda ölçüldü (02.01.2027, 1,2 GB boş bellek). İki sürüm arasında belirgin fark yok. Yeniden açma ikisinde de 1 sn hedefini aştı; aynı 0.6.0 paketi önceki ölçümde 0,8 sn'ydi, yani fark bilgisayarın o anki hâlinden. 0.8.0 ayrıca ölçülmedi.

| Art arda | 0.6.0 (2 ölçüm) | 0.9.0 (3 ölçüm) |
|---|---|---|
| İlk açılış | 4,1-5,2 sn | 4,0-4,8 sn |
| Yeniden açma | 2,0 sn | 1,9-2,1 sn |
| Kayıttan yanmaya, ortanca | 236-239 ms | 219-307 ms |
| Kayıttan yanmaya, %95 | 517-600 ms | 581-738 ms |
| Bellek | 451-463 MB | 445-466 MB |

0.5.0'daki uzun LumoraSocial süresi (401 ms) büyük ölçüde o anki yüktenmiş. 0.2.1'deki 174 ms'ye boş bilgisayarda yeniden bakılacak.

## 8. Yapılamayacak ya da sınırlı kalacaklar

**Analiz**
- Hiçbir durağan analiz bütün bağlantıları bulamaz. Çalışma anında kurulan adlar, `eval`, bağımlılık enjeksiyonu ve dışarıdan yüklenen eklentiler kaçabilir ya da "olası" kalır.
- Tipsiz JavaScript'te derleyici tek başına yetmiyor: LumoraSocial'daki 4.817 çağrının 1.224'ünü (%25) çözemedi. En sık görülenler Express ve DOM çağrıları; bir kısmı Fnatlas'ın kendi Express bilgisiyle kapanacak, hepsi değil.
- D1 (kullanılmayan kod) kesin hüküm vermez. Dışarıya açık paketlerde ve dinamik kullanımda yanlış öneri çıkabilir.
- E3 fonksiyon adı ve yeri aynı anda değişirse geçmişi kaybedebilir.
- E1 bütün commit'leri değil en çok 40 noktayı gösterir ve geçmişte dosya düzeyinde kalır. Kutu büyüklüğü dosyanın geçmişteki en büyük hâline göredir.
- E2 aynı commit'te değişmeyi sayar; tek commit'te çok iş toplanan repolarda yanıltabilir. 25'ten çok dosyaya dokunan commit'ler sayılmaz.
- D3 küçük parçaları (50 sözcükten az) ve araya satır eklenmiş kopyaları bir bütün olarak görmez. Tekdüze listeler "benzer" çıkabilir.
- D4 yalnızca doğrudan bağlantıya bakar; araya giren bir dosya üzerinden dolaylı erişim ihlal sayılmaz.
- D5 bir ölçü değil, bir özettir. Farklı projelerin puanı birbiriyle karşılaştırılmamalı; aynı projenin zaman içindeki değişimi anlamlıdır.
- B5 yalnızca haritadaki bağlantıları bilir. Dinamik kullanım, ayar dosyaları ve repo dışındaki kullananlar görünmez.
- B6 yalnızca commit edilmiş kodu karşılaştırır ve Git'in satır çakışması denetiminin yerini tutmaz. Tür uyuşmazlığını değil, silinen tanımları ve değer sayısını denetler.
- A5 dosya ve klasörler içindir; fonksiyonlar dosyadaki sırasında kalır. Bir dosya çok büyürse yanındaki kutular yine kayabilir.
- A6'da notun bağlı olduğu fonksiyonun adı ya da dosyası değişirse not silinmez, "artık yok" diye listede bekler.
- G4'te HTML dosyası salt okunurdur; canlı etki, yollar ve sağlık sekmesi içinde yoktur. Kod eklenirse, kodun içine yazılmış anahtarlar da girer; bunları bulan uyarı (EK9) 1.1.0'da.
- EK20 yalnızca kod dosyalarını sayar; ayar ve belge dosyaları şemada görünmez.
- EK6 yalnızca npm içindir. Adı çalışırken oluşan paketler "kullanılmıyor görünen" listesine düşebilir.

**Yol takibi**
- C1 başlangıçta yalnızca Express ile düz HTML/JS'i destekler. React, Next.js, Svelte ve Go sunucuları sonraki iş.
- EK17'de sütun düzeyi, sorguda sütun adı yazılıysa kesindir. EK18 döngünün kaç kez döneceğini bilemez, yalnızca yeri gösterir.
- EK19'da dışarıdan (mobil uygulama, webhook) çağrılan rotalar "çağrılmıyor" görünebilir.
- EK2'de commit karşılaştırması eski rotanın bağlandığı ön eki bilmez; bu yüzden commit riskindeki adres uyarısı "olası"dır. Kayıt anındaki uyarı eski hâli bildiği için kesin olabilir.
- C3 yalnızca kodda görünen SQL'i okur. ORM desteği ilk sürümde yok.
- C4 yalnızca Node.js (20 ve üstü) ve tarayıcı JavaScript'inde çalışır, kaydedilen programı yavaşlatır: saniyede yüz binlerce küçük çağrı yapan bir denemede 0,6 sn'lik program 2,7 sn sürdü. Sayılar tamdır; bir adımın içindeki sıra bilinmez, süreler ve kimin kimi çağırdığı örneklemeden gelir, çok kısa çağrılar kaçabilir. Zorla kapatılan programın son anı kaydedilmeyebilir. Değişken değeri, adres parametresi ve istek içeriği kaydedilmez.

**Diller**
- F2: Derleme etiketleri (`//go:build`) değerlendirilmez; aynı adın birden çok platform dosyası varsa hepsi haritada durur. Dışarıdaki bir arayüzü (ör. `io.Reader`) karşılayan yöntemler çağrılıyor görünmez.
- F4: MSBuild repodaki kodu çalıştırabildiği için proje dosyaları yalnızca okunur; kaynak üreteçlerinin ürettiği kod, `#if` koşulları ve projeler arası başvuru sınırları görülmez. XAML'deki olay bağlantıları haritada çizgi olmaz, ama o sınıflar kullanılmıyor da sayılmaz.
- F3: Türü yazılmamış parametre üzerinden yapılan çağrı en fazla "olası" olur; çalışırken kurulan ad ve modüller görülmez.
- F5: Vue'nun Options API'sinde şablondan çağrılan yöntemler "olası"dır.
- Yol takibi (C1, C3), etkilenen testleri çalıştırma (B4) ve hata çıktısından haritaya geçiş yeni dillere genişletilmedi; testler listelenir ama program onları çalıştıramaz.

**Test**
- B4 ilk sürümde `node --test`, Vitest ve Jest ile çalışır. Etkilenen test seçimi bağlantı grafiğine dayanır; dinamik bağlantı varsa test kaçabilir. Bu yüzden "hepsini çalıştır" da durur.
- "Testi yok", bir testten ulaşılamıyor demektir; gerçek kapsama ölçümü değildir. Gerçek kapsama için repoda hazır duran `lcov` raporu okunur (0.2.1); rapordan sonra değişen dosyalar gösterilmez.
- Hatadan haritaya: küçültülmüş (minify) kodun kaynak haritası çözülmez. Yolu tam uymayan ya da adı satırıyla tutmayan yer "olası" gösterilir.
- Elle eklenen bağlantı "elle" diye işaretlenir ve etki hesabında kesin sayılır. Bağlı fonksiyonun adı değişirse düzeltme beklemeye geçer.
- Mini pencere, ana pencere kapanınca kapanır.

**1.0.0'dan sonrası**
- J1: Çalışırken kurulan sorgular ve ham SQL dışındaki özel uzantılar "olası" kalır ya da görünmez. Entity Framework'te tablo adı ayarla değiştirilmişse o ayar da kodda yazılı olmalıdır.
- J2: Rotalarını çalışırken kuran ya da eklentiden alan sunucular eksik görünür.
- J3: Yalnızca aynı haritadaki gönderen ve dinleyen eşlenebilir; dış kuyruk sunucusundaki yönlendirme görülmez.
- K1: İlgili dilin araçları bilgisayarda kurulu olmalıdır. Go testleri bu bilgisayarda Go kurulu olmadığı için şimdilik denenemez.
- L2: Bir öneridir; bölmeyi program yapmaz.
- M1: Yalnızca haritadaki dosyalara bakar. `.env` ve `.gitignore` kapsamındakiler yine açılmaz, git geçmişindeki eski anahtarlar aranmaz. Yanlış uyarı verebilir.
- M2: Güvenlik denetiminin yerini tutmaz. Hiç uyarı çıkmaması kodun güvenli olduğunu göstermez.
- M3: Lisans hukuki olarak yorumlanmaz, yalnızca listelenir.
- N1: Repo içine dosya yazdığı için yalnızca açıkça istenince kurulur; var olan kancanın üstüne yazılmaz.
- N3: Dört dil ayrı ayrı büyük iş; hazır olan önce çıkar, hedefi tutmayan "deneysel" yazılır.
- N4: JetBrains Marketplace'te yayımlamak için repo sahibinin hesap açması gerekir; öncesinde dosyadan kurulur.
- N5: Apple'ın imzası ücretli olduğu için macOS sürümü imzasız olur ve ilk açılışta elle izin ister. Bu bilgisayarda Mac olmadığından derleme ve deneme GitHub Actions'ta yapılmalıdır.

**Dağıtım**
- Kurulum dosyası imzasız olacak, çünkü kod imzalama sertifikası ücretli. Windows SmartScreen ilk açılışta uyarı gösterebilir. Güncelleme dosyaları özetiyle doğrulanır, ama bu yayıncı imzasının yerini tutmaz. Açık kaynak projelere ücretsiz imza veren SignPath Foundation'a 1.0.0'a doğru başvurulabilir; kabulü garanti değil.
- G1, kurulu programın çözümleyicisini ayrı bir süreçte çalıştırır; program kurulu değilse çalışmaz, ikisi birlikte açıkken bellek kullanımı artar.
- G1 önce `.vsix` dosyası olarak verilir. VS Code Marketplace yayını için repo sahibinin yayıncı hesabı açması gerekir.
- **G3 "kotasız" kuralıyla kısmen çelişir:** GitHub Actions herkese açık repolarda ücretsizdir, özel repolarda aylık bir kullanım sınırı vardır. Bu özellik için kod zaten GitHub'dadır ve özet yine GitHub'da kalır.
- G3 gerçek bir GitHub PR'ında ve Linux'ta henüz denenmedi; yorum yazma ve güncelleme yerel bir deneme sunucusuna karşı sınandı. Action, sürüm etiketi yayımlanınca kullanılabilir.
- G5'te geçmiş, sağlık puanı geçmişi ve branch karşılaştırma tek repo ister. Repolar aynı diskte olmalı ve iç içe olmamalı.
- GitHub Actions ile otomatik derleme için `gh` oturumuna `workflow` izni gerekir; o zamana kadar sürümler yerelde derlenir.
- Yalnızca Windows x64.

## 9. Benzer araçlar ve fark

- **Code Atlas Live:** Ücretsiz ve Apache 2.0. Kendi sitesine göre kaydedince diyagramları yeniliyor, değişiklikleri diyagramda renklendiriyor ve API isteğinden veritabanına kadar sıra diyagramı çiziyor. Yani "kaydedince canlı güncelleme" tek başına bize özgü değil.
- **GitKraken Codemaps:** Kendi sitesinde erken erişimde; bağımlılık haritası ve ekip turları öne çıkıyor.

Bu yüzden Fnatlas şu dört noktaya dayanır:
1. Dosyanın değiştiğini değil, **değişen fonksiyonun kimleri etkilediğini** yakar.
2. Yol, API'den değil **ekrandaki düğmeden** başlar.
3. Her bağlantı **kesin ya da olası** diye işaretlidir ve doğruluk her sürümde ölçülüp yayımlanır.
4. Yapay zekâ, hesap ve sunucu gerektirmeyen, editörden bağımsız tek bir program.

## 10. 1. aşamanın iş sırası

1. Logo: 4-5 özgün SVG taslak yan yana, seçim, simgeler ve banner.
2. Doğruluk test seti ve ölçüm aracı (analizden önce).
3. Çekirdek: tarama, gizli dosya süzgeci, TypeScript çözümleyicisi, SQLite grafiği.
4. Artımlı güncelleme ve etki motoru; hız ölçümü.
5. Harita: yerleşim, yakınlaştırma, arama, kod paneli.
6. Canlı yanma.
7. Ayarlar iskeleti, kurulum, güncelleme.
8. README (Türkçe ve İngilizce), ölçüm sonuçları, 0.1.0 adayı.

## 11. Çalışma kuralları

- Her değişiklikten sonra `SURUM_NOTLARI.txt` güncellenir.
- Yapılmamış özellikler README'de "planlanan" yazılır.
- Özellik başına en çok 1-2 ekran görüntüsü.
- Biten her adım `main` dalına gönderilir; sürüm yayımlamak ayrıca onay ister.

## Kaynaklar

- TypeScript 7.1: https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/
- Code Atlas Live: https://www.codeatlas.live/
- GitKraken Codemaps: https://gitkraken.com/solutions/codemaps
- SignPath Foundation: https://signpath.org/terms
- electron-builder güncelleme: https://www.electron.build/docs/features/auto-update
