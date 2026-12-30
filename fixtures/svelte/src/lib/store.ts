import { writable } from 'svelte/store';

export const sayac = writable(0);

export function artir(n: number) {
  sayac.update((x) => x + n);
}
export function sifirla() {
  sayac.set(0);
}
