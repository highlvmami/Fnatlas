/** `Sepet.ekle` → `ekle`; `router.get('/')` gibi geri çağırma adları olduğu gibi kalır. */
export const shortName = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i > 0 && !name.endsWith(')') ? name.slice(i + 1) : name;
};
