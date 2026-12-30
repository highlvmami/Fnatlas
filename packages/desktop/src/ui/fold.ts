/** Türkçe harf ve büyük/küçük farkını yok sayar; uzunluğu değiştirmez. */
const MAP: Record<string, string> = { ı: 'i', İ: 'i', I: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ü: 'u', Ü: 'u', ö: 'o', Ö: 'o', ç: 'c', Ç: 'c' };
export const fold = (s: string): string => s.replace(/[ıİIşŞğĞüÜöÖçÇ]/g, (c) => MAP[c]!).toLowerCase();
