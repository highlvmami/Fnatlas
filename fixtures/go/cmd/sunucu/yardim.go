package main

import "net/http"

func yaz(w http.ResponseWriter, s string) {
	w.Write([]byte(s))
}
