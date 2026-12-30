using System.Collections.Concurrent;
using D = Ornek.Model.Durum;

namespace Ornek.Servis
{
    public interface IDepo<T> where T : IYazilir
    {
        Task<T?> BulAsync(int id);
        IEnumerable<T> Hepsi();
    }

    public partial class Depo : IDepo<Kayit>, IDisposable
    {
        public const int Sinir = 10;
        private readonly ConcurrentDictionary<int, Kayit> _kayitlar = new();
        public event Action<Kayit>? Eklendi;
        public static Depo Varsayilan { get; } = new();

        public async Task<Kayit?> BulAsync(int id)
        {
            await Task.Delay(1);
            // Temizle() yorum içinde
            return _kayitlar.TryGetValue(id, out var k) ? k : null;
        }

        public IEnumerable<Kayit> Hepsi() => _kayitlar.Values.Where(k => k.AcikMi()).OrderBy(k => k.Yaz());

        public void Ekle(int id, Kayit k)
        {
            _kayitlar[id] = k;
            Eklendi?.Invoke(k);
            Bildir(k);
        }

        public void Dispose() => Temizle();
    }
}
