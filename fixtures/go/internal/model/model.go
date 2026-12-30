package model

import "strings"

// Durum bir notun durumudur.
type Durum int

const (
	Acik Durum = iota
	Kapali
)

func (d Durum) Ad() string {
	if d == Kapali {
		return "kapalı"
	}
	return "açık"
}

type Temel struct {
	ID int
}

func (t *Temel) Kimlik() int { return t.ID }

type Not struct {
	Temel
	Baslik string
	Durum  Durum
	Alt    []*Not
}

func Yeni(baslik string) *Not {
	return &Not{Baslik: temizle(baslik), Durum: Acik}
}

func temizle(s string) string { return strings.TrimSpace(s) }
