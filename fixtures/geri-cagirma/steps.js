export const trim = (s) => s.trim();
export const lower = (s) => s.toLowerCase();
export function slug(s) {
  return s.replace(/\s+/g, '-');
}
