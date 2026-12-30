from app.modeller import Etiket, Kayit
from app.servis.depo import Depo


def kur():
    d = Depo()
    d.ekle(1, Kayit("a", [Etiket("b")]))
    return d


class TestDepo:
    def test_bul(self):
        depo = kur()
        assert depo.bul(1).ilk.kisa() == "b"

    async def test_bos(self):
        assert kur().hepsi()
