namespace Ornek.Model;

public enum Durum { Acik, Kapali }

public interface IYazilir
{
    string Yaz();
    string Baslik { get; }
}

public abstract class Taban : IYazilir
{
    protected int sayac;
    public abstract string Yaz();
    public virtual string Baslik => Kisalt("taban");
    protected static string Kisalt(string s) => s[..3];
}

public record Etiket(string Ad, int Sira)
{
    public string Kisa() => Ad;
}

public sealed class Kayit : Taban
{
    private readonly List<Etiket> _etiketler = new();
    public Durum Durum { get; set; } = Durum.Acik;
    public Kayit? Ust { get; init; }
    public IReadOnlyList<Etiket> Etiketler => _etiketler;

    public Kayit(string ad) { Ekle(ad); }
    public Kayit(string ad, int sira) : this(ad) { sayac = sira; }

    public override string Yaz() => string.Join(",", _etiketler.Select(e => e.Kisa())) + Baslik;
    public void Ekle(string ad) => Ekle(new Etiket(ad, _etiketler.Count));
    public void Ekle(Etiket e) => _etiketler.Add(e);
    public Kayit Kok() => Ust?.Kok() ?? this;
}

public static class Uzantilar
{
    public static bool AcikMi(this Kayit k) => k.Durum == Durum.Acik;
    public static string Kes(this string s, int n) => s[..n];
}
