import { sil } from '@/api';

export interface Not { id: number; baslik: string }

export function useNotlar() {
  const notlar: Not[] = [];
  function kaldir(id: number) {
    return sil(id);
  }
  return { notlar, kaldir };
}
