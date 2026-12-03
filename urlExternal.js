// src/map/urlExternal.js
// Legacy resolver: ?svc=<name>&url=<registryRoot>
// - Parses <service> + <layers>, handling service-level <defaults><baseUrl>,
//   per-layer <opacity>, <singleTile>, <proxy enabled>, and HTML in <layer desc>.
// - Keeps your reverse-order add so base layers render first (below overlays).

function asNum(v) {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function getViewFromUrl() {
  const p = new URLSearchParams(location.search);
  const lat = asNum(p.get('lat'));
  const lng = asNum(p.get('lng'));
  const zoom = asNum(p.get('zoom'));
  if (lat != null && lng != null) return { lat, lng, zoom };
  return null;
}

function parseBoolAttr(val, def = false) {
  if (val == null) return def;
  const s = String(val).trim().toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return def;
}

// Very small sanitizer so we can safely keep simple HTML (icons/spans) for labels
function sanitizeHtmlLabel(html) {
  // allow only <img> and <span> with a few safe attributes
  const div = document.createElement('div');
  div.innerHTML = html;
  const whitelist = { IMG: ['src', 'alt', 'title', 'width', 'height'], SPAN: ['class', 'title'] };

  const walker = document.createTreeWalker(div, NodeFilter.SHOW_ELEMENT, null);
  const toRemove = [];
  while (walker.nextNode()) {
    const el = /** @type {HTMLElement} */ (walker.currentNode);
    if (!whitelist[el.tagName]) {
      toRemove.push(el);
      continue;
    }
    // strip disallowed attributes
    for (const attr of Array.from(el.attributes)) {
      if (!whitelist[el.tagName].includes(attr.name.toLowerCase())) {
        el.removeAttribute(attr.name);
      }
    }
  }
  toRemove.forEach((n) => n.replaceWith(document.createTextNode(n.textContent || '')));
  return div.innerHTML;
}


function normUrl(u) {
  try {
    const url = new URL(u);
    // normalizamos quitando query y el slash final
    return url.origin + url.pathname.replace(/\/+$/, '') + '/';
  } catch {
    return (u || '').replace(/\?.*$/, '').replace(/\/+$/, '') + '/';
  }
}


/**
 * Filtra las capas del servicio legado que ya están en "mapas_base".
 * Modo 1 (opcional, exacto): si la app expone window.__VISOR_BASE_LAYERS__ (ver nota abajo),
 * se usa esa lista exacta.
 * Modo 2 (heurístico por defecto): evita duplicar los WMTS de idecan3 (Ortofoto/MTI/Callejero).
 */
function filterOutMapasBase(children) {
  // MODO 1: listado exacto expuesto por la app (opcional)
  const declared = Array.isArray(window.__VISOR_BASE_LAYERS__)
    ? window.__VISOR_BASE_LAYERS__.map(x => ({
      type: (x.type || '').toLowerCase(),
      url: normUrl(x.url || ''),
      layer: (x.layer || x.layers || '').trim(),
    }))
    : null;

  if (declared && declared.length) {
    return children.filter(n => {
      const cand = {
        type: (n.type || '').toLowerCase(),
        url: normUrl(n.url || ''),
        layer: (n.layer || n.layers || '').trim(),
      };
      return !declared.some(b =>
        b.type === cand.type && b.url === cand.url && b.layer === cand.layer
      );
    });
  }

  // MODO 2: heurística (sin exponer nada desde services.js)
  const KNOWN_WMTS_HOST = 'https://idecan3.grafcan.es/idecanarias/wmts/';
  const KNOWN_BASE_LAYERS = new Set(['WMS_Ortofoto', 'WMS_MTI', 'WMS_CA']);
  return children.filter(n => {
    const type = (n.type || '').toLowerCase();
    const url = normUrl(n.url || '');
    const layer = (n.layer || n.layers || '').trim();
    const looksBase = (type === 'wmts') && url === KNOWN_WMTS_HOST && KNOWN_BASE_LAYERS.has(layer);
    return !looksBase;
  });
}

/**
 * Map a <layer> XML element to your layer node schema (handles WMS/WMTS).
 * - Respects per-layer baseUrl; if missing, uses serviceDefaults.baseUrl (common in svcPlaDef).
 * - Copies opacity, singleTile, and proxy enabled flags when present.
 * - Keeps `name` (plain text) and `labelHtml` (sanitized HTML) so your UI can show icons/text.
 */
function layerXmlToNode(layerEl, serviceVisibilityEl, serviceDefaults) {
  // svc_type may be missing — we infer from URL later
  const svcType = (layerEl.getAttribute('svc_type') || '').toLowerCase();
  const id = layerEl.getAttribute('name') || 'LAYER';

  // desc can contain HTML (e.g., <img> + <span>)
  const rawDesc = layerEl.getAttribute('desc') || id;
  const plainName = rawDesc.replace(/<[^>]+>/g, '').trim() || id;
  const labelHtml = sanitizeHtmlLabel(rawDesc);

  // urls / names / format
  const format = (layerEl.querySelector('format')?.textContent || 'image/png').trim();
  const layerName = (layerEl.querySelector('layers')?.textContent || '').trim();

  // baseUrl can be missing — use <defaults><baseUrl> if present at service level
  let baseUrl = (layerEl.querySelector('baseUrl')?.textContent || '').trim();
  if (!baseUrl && serviceDefaults?.baseUrl) baseUrl = serviceDefaults.baseUrl;

  let baseUrlToPrint = (layerEl.querySelector('baseUrlToPrint')?.textContent || '').trim();
  if (!baseUrlToPrint && serviceDefaults?.baseUrlToPrint) baseUrlToPrint = serviceDefaults.baseUrlToPrint;

  // visibility
  const visibleAttr = layerEl.getAttribute('visible');
  const visible = parseBoolAttr(visibleAttr, true);

  // query configuration
  const queryUrl = (layerEl.querySelector('queryUrl')?.textContent || '').trim();
  const queryLayers = (layerEl.querySelector('queryLayers')?.textContent || '').trim();

  // extra attributes commonly used in svcPlaDef
  const opacityText = (layerEl.querySelector('opacity')?.textContent || '').trim();
  const opacity = opacityText ? Number(opacityText) : undefined;

  const singleTileAttr = layerEl.getAttribute('singleTile');
  const singleTile = typeof singleTileAttr === 'string' ? parseBoolAttr(singleTileAttr, false) : undefined;

  const proxyEnabled = parseBoolAttr(layerEl.querySelector('proxy')?.getAttribute('enabled'), false);

  // type: explicit, or inferred from URL
  let type = 'wms';
  if (svcType === 'wms' || svcType === 'wmts') {
    type = svcType;
  } else if (/\/wmts\??$/i.test(baseUrl)) {
    type = 'wmts';
  } else {
    type = 'wms';
  }

  const node = {
    id,
    name: plainName,       // plain text (safe for checkboxes/titles)
    labelHtml,             // sanitized HTML label for richer UI (optional)
    type,                  // 'wmts' or 'wms'
    url: baseUrl,
    baseUrlToPrint,
    layer: layerName,      // WMTS uses "layer"
    layers: layerName,     // WMS uses "layers"
    format,
    visible,
    opacity: opacity ?? 1,
    iconType: type,
  };

  // 🔧 FIX: Catastro (ovc.catastro.meh.es) fails on WMS 1.3.0 with "SRS Invalido"
  if (baseUrl.includes('ovc.catastro.meh.es')) {
    node.version = '1.1.1';
  }

  if (queryUrl) node.infoUrl = queryUrl;
  if (queryLayers) node.queryLayers = queryLayers;

  // Optional min/max zoom from <visibility min / max> at service level
  if (serviceVisibilityEl) {
    const min = serviceVisibilityEl.getAttribute('min');
    const max = serviceVisibilityEl.getAttribute('max');
    if (min != null) node.minZoom = Number(min);
    if (max != null) node.maxZoom = Number(max);
  }

  // Carry singleTile/proxy hints for renderers that support them
  if (typeof singleTile === 'boolean') node.singleTile = singleTile;
  if (proxyEnabled) node.proxy = true;

  return node;
}

/** Try to fetch the registry XML directly; if CORS, use Vite proxy (/{subdomain}-proxy/...). */
async function fetchRegistryXmlText(registryRoot) {
  const root = registryRoot.endsWith('/') ? registryRoot : registryRoot + '/';

  // 1) Try direct fetch first (same-origin or server with CORS)
  try {
    const res = await fetch(root, { mode: 'cors', credentials: 'omit' });
    if (res.ok) return await res.text();
  } catch (_) {
    // ignore and try proxy
  }

  // 2) Fallback: if target is *.grafcan.es and we're NOT on that origin,
  // route via local dev/nginx proxy prefix so we avoid CORS.
  const m = root.match(/^https:\/\/([\w.-]+)\.grafcan\.es\//i);
  if (m) {
    const subdomain = m[1]; // e.g. 'visor', 'pre-visor', 'previsor'
    const proxyPrefix = `/${subdomain.replace(/\./g, '-')}-proxy/`;
    const sameOrigin = location.hostname === `${subdomain}.grafcan.es`;
    if (!sameOrigin) {
      const proxied = root.replace(/^https:\/\/[\w.-]+\.grafcan\.es\//i, proxyPrefix);
      try {
        const res2 = await fetch(proxied, { mode: 'cors', credentials: 'omit' });
        if (res2.ok) return await res2.text();
      } catch (_) {
        // proxy not configured for this subdomain
      }
    }
  }

  throw new Error(`Cannot fetch registry XML from ${root} (CORS/404)`);
}

/**
 * Public, async: getExternalNodeFromLegacyAsync()
 * Reads ?svc=<name>&url=<registryRoot>, resolves the legacy service and returns
 * a folder node with its layers (reversed so base maps end up at the bottom).
 * Returns null if params are missing.
 */
export async function getExternalNodeFromLegacyAsync() {
  const p = new URLSearchParams(location.search);
  const svc = p.get('svc');
  const registryRoot = p.get('url');
  if (!svc || !registryRoot) return null;

  const xmlText = await fetchRegistryXmlText(registryRoot);
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');

  // Accept exact svc, svc without ".json", and svc with ".json"
  const targetNames = [svc, svc.replace(/\.json$/i, ''), `${svc}.json`];

  const serviceEls = Array.from(doc.querySelectorAll('service[name]'));
  const svcEl = serviceEls.find((el) => targetNames.includes(el.getAttribute('name')));
  if (!svcEl) {
    console.warn(`Legacy service "${svc}" not found in registry ${registryRoot}`);
    return null;
  }

  const folderName = svcEl.getAttribute('desc') || svcEl.getAttribute('name') || 'Servicio legado';
  const visibilityEl = svcEl.querySelector(':scope > visibility');

  // Service-level defaults (e.g., svcPlaDef provides <defaults><baseUrl>…</baseUrl>)
  const queryEl = svcEl.querySelector(':scope > query');
  const serviceDefaults = {
    baseUrl: (svcEl.querySelector(':scope > defaults > baseUrl')?.textContent || '').trim() || undefined,
    baseUrlToPrint: (svcEl.querySelector(':scope > defaults > baseUrlToPrint')?.textContent || '').trim() || undefined,
    legendUrl: (svcEl.querySelector(':scope > legend')?.textContent || '').trim() || undefined,
    printLegendUrl: (svcEl.querySelector(':scope > printLegend')?.textContent || '').trim() || undefined,
    queryUrl: (queryEl?.querySelector(':scope > queryUrl')?.textContent || '').trim() || undefined,
    queryLayers: (queryEl?.querySelector(':scope > queryLayers')?.textContent || '').trim() || undefined,
  };

  const layerEls = Array.from(svcEl.querySelectorAll(':scope > layers > layer'));
  // Build nodes y reverse para que los mapas base queden al fondo en el primer render
  let children = layerEls
    .map((el) => layerXmlToNode(el, visibilityEl, serviceDefaults))
    .reverse();

  // 🔧 NUEVO: filtrar capas ya presentes en mapas_base
  children = filterOutMapasBase(children);

  // Derive the API proxy base URL from the registryRoot
  let proxyBaseUrl = new URL('/api/v1.0/proxy/?p1=', normUrl(registryRoot)).href;

  // Localhost CORS workaround for tile proxying
  if (/localhost|127\.0\.0\.1/.test(location.hostname)) {
    const m = registryRoot.match(/^https:\/\/([\w.-]+)\.grafcan\.es\//i);
    if (m) {
      const subdomain = m[1];
      proxyBaseUrl = `/${subdomain.replace(/\./g, '-')}-proxy/api/v1.0/proxy/?p1=`;
    }
  }

  children.forEach((n) => {
    if (n.proxy) n.proxyBaseUrl = proxyBaseUrl;
  });

  // Si hay legend a nivel servicio y la capa no trae propia, la heredamos
  if (serviceDefaults.legendUrl) {
    children.forEach((n) => {
      if (!n.legend) n.legend = serviceDefaults.legendUrl;
    });
  }

  // Si hay queryUrl a nivel servicio y la capa no trae propia, la heredamos
  if (serviceDefaults.queryUrl) {
    children.forEach((n) => {
      if (!n.infoUrl) n.infoUrl = serviceDefaults.queryUrl;
    });
  }

  // Si hay queryLayers a nivel servicio y la capa no trae propia,
  // usamos el propio nombre de la capa (node.layers) como fallback antes
  // de aplicar el queryLayers del servicio, porque el WMTS usa el mismo
  // nombre en WMS (e.g. WMS_CA_TXT, no WMS_CA).
  if (serviceDefaults.queryLayers) {
    children.forEach((n) => {
      if (!n.queryLayers) {
        // Prefer the layer's own layer name — it matches the WMS query name
        // on IDECanarias WMTS services (e.g. WMS_CA_TXT, not WMS_CA)
        n.queryLayers = n.layers || n.layer || serviceDefaults.queryLayers;
      }
    });
  }

  return {
    id: 'EXTERNAL_LEGACY',
    name: folderName,
    type: 'folder',
    expanded: true,
    children,
  };
}
