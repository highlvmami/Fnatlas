using Ornek.Servis;
using static Ornek.Ui.Yardim;

namespace Ornek.Ui;

public class Pencere
{
    private readonly Depo _depo;
    private readonly IDepo<Kayit> _okur;

    public Pencere(Depo depo)
    {
        _depo = depo;
        _okur = depo;
        _depo.Eklendi += Yenile;
        _depo.Eklendi += k => k.Ekle("yeni");
    }

    private void Yenile(Kayit k) => Goster(k.Kok());

    public async Task AcAsync(object nesne)
    {
        var kayit = await _okur.BulAsync(1);
        kayit?.Ekle(new Etiket("a", 1));
        foreach (var (ad, sira) in Ciftler()) Yazdir(ad);
        switch (nesne)
        {
            case Etiket e when e.Sira > 0: e.Kisa(); break;
            case IYazilir y: y.Yaz(); break;
        }
        foreach (var k in _okur.Hepsi())
            Goster(k.Etiketler.First());

        void Goster(Etiket e) => Yazdir(e.Kisa());
    }

    private static List<(string Ad, int Sira)> Ciftler() => [];
    private void Goster(Kayit k) => Yazdir(k.Yaz());
    private void Goster(string s) => Yazdir(s);

    private sealed class Ic
    {
        public Kayit Yap() => new("ic", 2) { Durum = Durum.Kapali };
    }

    public Kayit Uret() { Ic ic = new(); return ic.Yap(); }
}
