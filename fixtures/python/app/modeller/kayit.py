from __future__ import annotations

from dataclasses import dataclass

from .taban import Taban


@dataclass
class Etiket:
    ad: str

    def kisa(self) -> str:
        return self.ad[:3]


class Kayit(Taban):
    def __init__(self, ad, etiketler: list[Etiket]):
        super().__init__(ad)
        self.etiketler = etiketler
        self.ust: Kayit | None = None

    def sozluk(self):
        return {"ad": self.ad, "etiket": [e.kisa() for e in self.etiketler]}

    @property
    def ilk(self) -> Etiket:
        return self.etiketler[0]

    @classmethod
    def bos(cls):
        return cls("", [])

    def kok(self):
        if self.ust:
            return self.ust.kok()
        return self
