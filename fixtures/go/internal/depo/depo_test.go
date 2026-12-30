package depo

import (
	"testing"

	"ornek.com/not/internal/model"
)

func TestBul(t *testing.T) {
	b := YeniBellek()
	b.Ekle(model.Yeni("a"))
	if n, _ := b.Bul(0); n.Yaz() == "" {
		t.Fatal("boş")
	}
	testler := []struct {
		ad string
		n  *model.Not
	}{{"a", model.Yeni("b")}}
	for _, x := range testler {
		x.n.Yaz()
	}
}
