package depo

import (
	"errors"
	"sync"

	m "ornek.com/not/internal/model"
)

var ErrYok = errors.New("yok")

type Okur interface {
	Bul(id int) (*m.Not, error)
}

type Depo interface {
	Okur
	Ekle(n *m.Not) error
}

type Bellek struct {
	mu     sync.Mutex
	notlar map[int]*m.Not
}

func YeniBellek() *Bellek {
	return &Bellek{notlar: map[int]*m.Not{}}
}

func (b *Bellek) Bul(id int) (*m.Not, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	n, ok := b.notlar[id]
	if !ok {
		return nil, ErrYok
	}
	n.Yaz()
	return n, nil
}

func (b *Bellek) Ekle(n *m.Not) error {
	b.notlar[n.Kimlik()] = n
	return nil
}

type Sahte struct{}

func (Sahte) Bul(ad string) (*m.Not, error) { return nil, nil }

func Sec[T any](xs []T, f func(T) bool) []T {
	var out []T
	for _, x := range xs {
		if f(x) {
			out = append(out, x)
		}
	}
	return out
}
