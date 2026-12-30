import sqlite3
from contextlib import contextmanager
from typing import Optional

from app.modeller import Kayit, TemelSinif

SINIR = 50


class Depo:
    def __init__(self, yol: str = ":memory:"):
        self.baglanti = sqlite3.connect(yol)
        self.onbellek: dict[int, Kayit] = {}

    def bul(self, kimlik: int) -> Optional[Kayit]:
        return self.onbellek.get(kimlik)

    def hepsi(self):
        return list(self.onbellek.values())[:SINIR]

    def ekle(self, kimlik, kayit: TemelSinif):
        kayit.dogrula()
        self.onbellek[kimlik] = kayit
        self.baglanti.commit()

    def kapat_depo(self):
        self.baglanti.close()


@contextmanager
def ac(yol):
    depo = Depo(yol)
    try:
        yield depo
    finally:
        depo.kapat_depo()
