// Servicio de toponimia de GRAFCAN, el mismo que usa el visor oficial
// (settings.toolSearch.topo de visor.grafcan.es). Sustituye al antiguo
// /ol3/grafcan/searchJSONP.php, que dejó de existir con la migración del visor.
// Devuelve XML con `Access-Control-Allow-Origin: *`, así que se consulta con
// fetch en vez de inyectar un <script> JSONP.
//
// Diferencias con el endpoint antiguo:
// - No admite `callback`: no hay JSONP.
// - Ignora `codmun`; el filtro municipal se hace en cliente (ver search.js).
// - La variante por bbox (/busquedas/toponimoxmlbbox/...) responde 502.

export const SEARCH_ENDPOINT = 'https://visor.grafcan.es/busquedas/toponimoxml';

export function buildSearchUrl(term, pageSize) {
  return `${SEARCH_ENDPOINT}/1/${pageSize}/?texto=${encodeURIComponent(term)}`;
}

// Convierte <rows><row><campo>valor</campo>…</row></rows> en objetos planos.
export function parseToponymXml(text, Parser = globalThis.DOMParser) {
  const doc = new Parser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('El servicio de búsqueda devolvió un XML no válido.');
  }
  return Array.from(doc.getElementsByTagName('row'), (row) => {
    const fields = {};
    for (const child of Array.from(row.children)) fields[child.tagName] = child.textContent ?? '';
    return fields;
  });
}

export async function fetchToponyms(term, { pageSize, signal, fetchImpl = fetch, Parser } = {}) {
  const response = await fetchImpl(buildSearchUrl(term, pageSize), { signal, credentials: 'omit' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseToponymXml(await response.text(), Parser);
}
