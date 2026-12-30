export function tarih(d: Date): string {
  return iki(d.getDate());
}
function iki(n: number): string {
  return String(n).padStart(2, '0');
}
export function odakla(el: HTMLElement) {
  el.focus();
}
export class Liste {
  ogeler: string[] = [];
  ekle(ad: string) {
    this.ogeler.push(ad);
  }
  sil(ad: string) {
    this.ogeler = this.ogeler.filter((x) => x !== ad);
  }
}
