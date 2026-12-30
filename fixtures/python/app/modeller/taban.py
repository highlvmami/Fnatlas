import json


class Taban:
    alanlar = []

    def __init__(self, ad):
        self.ad = ad

    def dogrula(self):
        return bool(self.ad)

    def yaz(self):
        # self.kaydet() yorum içinde: sayılmaz
        if not self.dogrula():
            raise ValueError("ad boş: kaydet()")
        return json.dumps(self.sozluk())

    def sozluk(self):
        return {}
