// Hook di risoluzione dei moduli per i test in Node (vedi register.js): '@legacy/x.js' → <root>/js/x.js.
const LEGACY = new URL('../../js/', import.meta.url);

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@legacy/')) return next(new URL(specifier.slice('@legacy/'.length), LEGACY).href, context);
  return next(specifier, context);
}
