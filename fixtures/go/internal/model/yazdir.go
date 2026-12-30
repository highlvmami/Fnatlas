package model

import "fmt"

func (n *Not) Yaz() string {
	// temizle(n.Baslik) yorum içinde
	return fmt.Sprintf("%d %s %s", n.Kimlik(), n.Baslik, n.Durum.Ad())
}

func (n *Not) Gez(f func(*Not) error) error {
	for _, a := range n.Alt {
		if err := f(a); err != nil {
			return err
		}
		a.Gez(f)
	}
	return nil
}
