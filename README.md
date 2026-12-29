<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg" />
    <img src="docs/banner-light.svg" alt="Fnatlas: See what your change touches." width="100%" />
  </picture>
</p>

<p align="center">
  <img alt="Durum: planlama" src="https://img.shields.io/badge/durum-planlama-F08700" />
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows%20x64-1C2129" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6" />
  <img alt="Kod bilgisayarda kalır" src="https://img.shields.io/badge/kod-bilgisayar%C4%B1nda%20kal%C4%B1r-2E7D5B" />
  <a href="LICENSE"><img alt="Lisans: MIT" src="https://img.shields.io/badge/lisans-MIT-5B6270" /></a>
</p>

<p align="center"><b>Türkçe</b> · <a href="README.en.md">English</a> · <a href="PLAN.md">Tasarım ve plan</a> · <a href="SURUM_NOTLARI.txt">Sürüm notları</a></p>

Fnatlas, bir kod reposunu gezilebilir, canlı bir haritaya çevirir. Bir dosyayı kaydedersin; değişen fonksiyon ve onu kullanan her yer haritada yanar.

> [!NOTE]
> Proje planlama aşamasında, henüz indirilebilir bir sürüm yok. Aşağıdaki özelliklerin hepsi **planlanan** özelliklerdir. Yukarıdaki banner bir çizimdir, ekran görüntüsü değildir.

## Ne işe yarayacak?

| Soru | Fnatlas'ın cevabı |
|---|---|
| Bunu değiştirirsem nereler etkilenir? | Kaydettiğin anda etkilenen fonksiyonlar yanar: doğrudan olanlar parlak, dolaylı olanlar soluk. |
| Bu düğme aslında ne yapıyor? | Tıklamadan API'ye, servise ve veritabanı tablosuna kadar yolu çizer. |
| Bu sütunu değiştirsem ne bozulur? | Aynı yolu tersten izler: tablodan koda, API'ye ve düğmeye. |
| Bu hata nereden geldi? | Hata çıktısını yapıştırırsın, geçtiği fonksiyonlar sırayla yanar. |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/path-dark.svg" />
    <img src="docs/path-light.svg" alt="Düğme, API, servis ve tablo arasındaki yol" width="100%" />
  </picture>
</p>

## Bilmediğini söyleyen harita

Hiçbir kod analizi her bağlantıyı bulamaz. Fnatlas emin olduğu ile tahmin ettiğini ayırır:

| | Haritada | Anlamı |
|---|---|---|
| **Kesin** | düz çizgi | Derleyici tek bir hedef buldu |
| **Olası** | kesikli çizgi | Birden çok aday var ya da ad çalışma anında kuruluyor |
| **Çözülemeyen** | dosya başına sayı | Hedef bulunamadı; gizlenmez |

Doğruluk, bağlantıları elle yazılmış örnek projelerle ölçülecek ve her sürümde burada yayımlanacak.

## İlkeler

- **Ücretsiz ve sınırsız.** Hesap, API anahtarı, kota ve yapay zekâ özelliği yok.
- **Kod bilgisayarında kalır.** İnternet yalnızca güncelleme kontrolü ve isteğe bağlı GitHub özelliği için kullanılır.
- **Kodunu kendiliğinden çalıştırmaz.** Testler ve çalışma anı kaydı yalnızca sen başlatınca çalışır.
- **Gizli dosyaları açmaz.** `.env`, anahtarlar ve `.gitignore` kapsamındakiler atlanır.

## Yol haritası

| Aşama | Sürüm | Neler gelecek | Durum |
|---|---|---|---|
| 1. Temel | 0.1 | Harita, arama, kod önizleme, canlı etki, etki geçmişi, iki yer arasındaki yol, "neden bağlı?", TypeScript/JavaScript | planlanan |
| 2. Günlük kullanım | 0.2 | Commit öncesi risk özeti, etkilenen testler, kırılan çağrı uyarısı, kullanılmayan kod, hatadan haritaya, mini pencere, VS Code eklentisi, terminal komutu | planlanan |
| 3. Yol takibi | 0.3 | Düğmeden tabloya yol, API listesi, sütun etkisi, korumasız adresler, döngüde sorgu | planlanan |
| 4. Diller | 0.4 | Go, Svelte ve Vue, Python, C# | planlanan |
| 5. Geçmiş ve sağlık | 0.5 | Zaman çubuğu, birlikte değişen dosyalar, kopya kod, mimari kurallar, sağlık puanı | planlanan |
| 6. İleri | 0.6 → 1.0 | Notlar, rehberli tur, "silsem ne olur?", branch karşılaştırma, çalışma anı kaydı, PR özeti, HTML paylaşımı, çoklu repo | planlanan |
| Sonrası | 1.1 | React ve Next.js için yol takibi | planlanan |

Bütün maddeler ve nasıl yapılacakları [PLAN.md](PLAN.md) dosyasında.

## Mimari

Masaüstü programı, terminal komutu ve VS Code eklentisi aynı çekirdeği kullanacak.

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

## Hız

Program henüz yazılmadı. Teknoloji seçimi için yalnızca derleyici katmanı ölçüldü (TypeScript 7.1, i5-1235U, 8 GB RAM):

| Repo | Dosya | Çağrı | İlk tarama | Tek dosya değişince |
|---|---|---|---|---|
| LumoraSocial | 58 | 4.817 | 0,4 sn | 6 ms |
| Zelvo | 211 | 15.460 | 2,2 sn | 19 ms |
| PackWhisper | 133 | 35.815 | 1,6 sn | 9 ms |

Bu sayılara veritabanı ve çizim dahil değildir. Kayıttan haritanın yanmasına kadar hedef, orta boy bir repoda ortanca 300 ms.

## Kurulum ve terminal komutları

İlk sürüm (0.1) çıkınca burada olacak. Kurulum dosyası imzasız olacağı için Windows ilk açılışta uyarı gösterebilir.

## Bilinen sınırlar

- Çalışma anında kurulan adlar, `eval` ve benzeri dinamik bağlantılar kaçabilir.
- Yol takibi önce yalnızca Express ile düz HTML/JS'i destekleyecek; ORM desteği ilk sürümde yok.
- Tipsiz JavaScript ve Python'da doğruluk TypeScript'ten düşük olacak.
- Yalnızca Windows x64.

Tam liste: [PLAN.md, bölüm 8](PLAN.md#8-yapılamayacak-ya-da-sınırlı-kalacaklar).

## Lisans

[MIT](LICENSE) © 2026 Muhammet Oruçoğlu
