/** `Sepet.ekle` → `ekle`; `router.get('/')` gibi geri çağırma adları olduğu gibi kalır. */
export const shortName = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i > 0 && !name.endsWith(')') ? name.slice(i + 1) : name;
};

/** Bağlantıları çözülen uzantılar. */
export const CODE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue|py|go|cs)$/i;
export const GENERATED = /\.min\.(?:js|css|mjs)$|\.d\.[cm]?ts$|\.map$|\.(?:g|g\.i|designer)\.cs$|(?:^|\/)AssemblyInfo\.cs$|\.pb\.go$|_pb2(?:_grpc)?\.py$/i;
export const isCode = (f: string): boolean => CODE.test(f) && !GENERATED.test(f);
export const isTest = (f: string): boolean => isCode(f) && (/(?:^|\/)(?:__tests__|tests?|specs?|e2e)\//i.test(f) || /[._-](?:test|spec|e2e)\.[cm]?[jt]sx?$/i.test(f) || /(?:^|\/)test[._-][^/]*$/i.test(f) || /_test\.(?:go|py)$|(?:^|\/)conftest\.py$|(?:^|\/)[^/]*Tests?\.cs$|(?:^|\/)[^/]*\.?Tests?\/.*\.cs$/.test(f));
