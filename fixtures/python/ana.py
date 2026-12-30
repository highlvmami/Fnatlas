import app.servis.rapor
from app.modeller import *
from app.servis.rapor import calistir as baslat


def ana():
    app.servis.rapor.ozetle("x.db")
    baslat("sec", [Kayit.bos()])


if __name__ == "__main__":
    ana()
