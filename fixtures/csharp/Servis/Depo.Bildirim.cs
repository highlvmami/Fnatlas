namespace Ornek.Servis;

public partial class Depo
{
    private void Bildir(Kayit k)
    {
        if (k is { Durum: Durum.Kapali }) return;
        Console.WriteLine($"{k.Yaz().Kes(Sinir)}");
    }

    private void Temizle() => _kayitlar.Clear();
}
