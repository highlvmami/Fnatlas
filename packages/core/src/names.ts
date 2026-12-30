/** `Sepet.ekle` → `ekle`; `router.get('/')` gibi geri çağırma adları olduğu gibi kalır. */
export const shortName = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i > 0 && !name.endsWith(')') ? name.slice(i + 1) : name;
};

/** Bağlantıları çözülen uzantılar. */
export const CODE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue)$/i;
export const GENERATED = /\.min\.(?:js|css|mjs)$|\.d\.[cm]?ts$|\.map$/i;
export const isCode = (f: string): boolean => CODE.test(f) && !GENERATED.test(f);
export const isTest = (f: string): boolean => isCode(f) && (/(?:^|\/)(?:__tests__|tests?|specs?|e2e)\//i.test(f) || /[._-](?:test|spec|e2e)\.[cm]?[jt]sx?$/i.test(f) || /(?:^|\/)test[._-][^/]*$/i.test(f));
