from . import depo as depolar
from .depo import SINIR
from ..modeller import Etiket, Kayit


def ozetle(yol):
    with depolar.ac(yol) as d:
        for k in d.hepsi():
            satir(k)
        ilk = d.bul(1)
        if ilk:
            ilk.yaz()
            ilk.ilk.kisa()
    return SINIR


def satir(k, bicim=str.upper):
    def sus(metin):
        return bicim(metin)

    return sus(k.kok().ad)


def ad_yaz(nesne):
    if isinstance(nesne, Etiket):
        return nesne.kisa()
    return nesne.sozluk()


def secili(kayitlar: list[Kayit]):
    ozetle = [k for k in kayitlar if k.dogrula()]
    sirali = sorted(ozetle, key=lambda k: k.kok())
    for i, k in enumerate(sirali):
        k.yaz()
    return ozetle


ISLEMLER = {"ozet": ozetle, "sec": secili}


def calistir(ad, veri):
    return ISLEMLER[ad](veri)
