// Cargador compatible con las configuraciones históricas y con el formato JSON moderno.
// Prioridad: configText, configBase64, config (JSON/módulo/data URL) y CONFIG_SERVICES.

const REMOTE_CONFIG_MIRRORS = [
  {
    origin: 'https://visor.grafcan.es',
    sourcePath: '/idecore/data/config/',
    localPath: '/config-cache/visor-grafcan/',
  },
];

export function normalizeConfig(value) {
  if (Array.isArray(value)) return { services: value, crs: null, ui: {} };
  if (value && Array.isArray(value.services)) {
    return { services: value.services, crs: value.crs ?? null, ui: value.ui ?? {} };
  }
  return null;
}

export function resolveConfigUrl(value, href = location.href) {
  if (!value) return null;
  if (/^data:/i.test(value)) return value;
  try {
    const pageUrl = new URL(href);
    const configUrl = new URL(value, pageUrl);
    const mirror = REMOTE_CONFIG_MIRRORS.find(({ origin, sourcePath }) => (
      configUrl.origin === origin
      && configUrl.pathname.startsWith(sourcePath)
      && configUrl.pathname.toLowerCase().endsWith('.json')
    ));

    if (!mirror) {
      if (configUrl.origin !== pageUrl.origin
        && configUrl.protocol === 'https:'
        && !/\.(?:m?js)$/i.test(configUrl.pathname)
        && configUrl.searchParams.get('module') !== '1') {
        const imported = new URL('/config-import', pageUrl.origin);
        imported.searchParams.set('url', configUrl.toString());
        return imported.toString();
      }
      return configUrl.toString();
    }

    const relativePath = configUrl.pathname.slice(mirror.sourcePath.length);
    const localUrl = new URL(`${mirror.localPath}${relativePath}`, pageUrl.origin);
    localUrl.search = configUrl.search;
    return localUrl.toString();
  } catch {
    return null;
  }
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function parseDataUrl(url) {
  const match = url.match(/^data:([^,]*?),(.*)$/is);
  if (!match) return null;
  const metadata = match[1];
  const payload = match[2];
  const raw = /;base64/i.test(metadata) ? decodeBase64(payload) : decodeURIComponent(payload);
  if (/javascript|ecmascript/i.test(metadata)) {
    const blobUrl = URL.createObjectURL(new Blob([raw], { type: 'text/javascript' }));
    try {
      const module = await import(/* @vite-ignore */ blobUrl);
      return normalizeConfig(module.default) || normalizeConfig(module);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }
  return normalizeConfig(JSON.parse(raw));
}

async function loadFromUrl(url) {
  if (/^data:/i.test(url)) return parseDataUrl(url);
  if (/\.(?:m?js)(?:[?#]|$)/i.test(url) || /[?&]module=1\b/i.test(url)) {
    try {
      const module = await import(/* @vite-ignore */ url);
      const config = normalizeConfig(module.default) || normalizeConfig(module);
      if (config) return config;
    } catch (error) {
      console.warn('No se pudo importar la configuración como módulo; se probará como JSON.', error);
    }
  }
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return normalizeConfig(await response.json());
}

export async function loadExternalConfig(search = location.search) {
  const params = new URLSearchParams(search);
  try {
    const text = params.get('configText');
    if (text) {
      const config = normalizeConfig(JSON.parse(text));
      if (config) return config;
    }

    const base64 = params.get('configBase64');
    if (base64) {
      const config = normalizeConfig(JSON.parse(decodeBase64(base64)));
      if (config) return config;
    }

    const configParam = params.get('config');
    const url = resolveConfigUrl(configParam);
    if (url) {
      const config = await loadFromUrl(url);
      if (config) return config;
      console.warn('La configuración no contiene un array services:', url);
    }
  } catch (error) {
    console.warn('No se pudo cargar la configuración externa:', error);
  }

  if (globalThis.CONFIG_SERVICES) return normalizeConfig(globalThis.CONFIG_SERVICES);
  return null;
}
