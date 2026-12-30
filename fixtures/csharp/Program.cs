using Ornek.Servis;
using Ornek.Ui;

var depo = Depo.Varsayilan;
depo.Ekle(1, new Kayit("ilk"));
var pencere = new Pencere(depo);
await pencere.AcAsync(Calistir());

string Calistir() => pencere.Uret().Baslik;
