package main

import (
	"log"
	"net/http"

	"ornek.com/not/internal/depo"
	"ornek.com/not/internal/model"
)

type sunucu struct {
	depo depo.Depo
	yol  map[string]http.HandlerFunc
}

func main() {
	s := &sunucu{depo: depo.YeniBellek()}
	s.kur()
	if err := s.depo.Ekle(model.Yeni("ilk")); err != nil {
		log.Fatal(err)
	}
	go s.dinle(":80")
}

func (s *sunucu) kur() {
	s.yol = map[string]http.HandlerFunc{"/": s.ana}
	http.HandleFunc("/not", s.not)
}

func (s *sunucu) dinle(adres string) { http.ListenAndServe(adres, nil) }

func (s *sunucu) ana(w http.ResponseWriter, r *http.Request) {}

func (s *sunucu) not(w http.ResponseWriter, r *http.Request) {
	n, err := s.depo.Bul(1)
	if err == depo.ErrYok {
		return
	}
	acik := depo.Sec(n.Alt, func(x *model.Not) bool { return x.Durum == model.Acik })
	for _, model := range acik {
		yaz(w, model.Yaz())
	}
	n.Gez(func(x *model.Not) error {
		yaz(w, x.Durum.Ad())
		return nil
	})
	switch v := any(n).(type) {
	case *model.Not:
		v.Kimlik()
	}
}
