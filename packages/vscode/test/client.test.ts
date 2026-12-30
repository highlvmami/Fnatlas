import { describe, expect, it } from 'vitest';
import { locate } from '../src/client.ts';

describe('kaydedilmemiş belgede satır bulma', () => {
  const saved = ['a', 'function x() {', '}', 'function y() {', '}'];
  it('üste eklenen satırları izler', () => expect(locate(saved, ['yeni', 'yeni', ...saved], 4)).toBe(6));
  it('silinen tanımı göstermez', () => expect(locate(saved, ['a'], 2)).toBe(null));
  it('aynı satırlardan en yakınını seçer', () => expect(locate(saved, [...saved, '', '}'], 5)).toBe(5));
});
