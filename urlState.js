export const DEFAULT_URL_MARKER_ICON = '/icons/chincheta-local.svg';

const MARKER_ICON_ALIASES = new Map([
  ['default', DEFAULT_URL_MARKER_ICON],
  ['chincheta', DEFAULT_URL_MARKER_ICON],
  ['chincheta-azul', DEFAULT_URL_MARKER_ICON],
  ['sede', DEFAULT_URL_MARKER_ICON],
]);

function finiteParam(params, name) {
  const raw = params.get(name);
  if (raw == null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function getViewFromUrl(search = location.search) {
  const params = new URLSearchParams(search);
  const lat = finiteParam(params, 'lat');
  const lng = finiteParam(params, 'lng');
  const zoom = finiteParam(params, 'zoom');
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    lat,
    lng,
    zoom: Number.isFinite(zoom) ? zoom : null,
    srid: params.get('srid')?.trim() || null,
  };
}

export function resolveUrlMarkerIcon(value, pageHref = location.href) {
  const requested = value?.trim();
  if (!requested) return { url: DEFAULT_URL_MARKER_ICON, fallback: false };

  const alias = MARKER_ICON_ALIASES.get(requested.toLowerCase());
  if (alias) return { url: alias, fallback: false };

  try {
    const pageUrl = new URL(pageHref);
    const iconUrl = new URL(requested, pageUrl);
    const safePath = iconUrl.pathname.startsWith('/icons/')
      && !iconUrl.pathname.includes('..')
      && /^\/icons\/[a-z0-9/_-]+\.(?:svg|png|webp|jpe?g)$/i.test(iconUrl.pathname);
    const sameOrigin = iconUrl.origin === pageUrl.origin;
    if (sameOrigin && safePath && !iconUrl.search && !iconUrl.hash) {
      return { url: iconUrl.pathname, fallback: false };
    }
  } catch {
    // Un icono no válido no debe impedir que se muestre el marcador.
  }

  return { url: DEFAULT_URL_MARKER_ICON, fallback: true };
}

export function getUrlMarkerRequest(search = location.search, pageHref = location.href) {
  const params = new URLSearchParams(search);
  const requested = params.has('mklat') || params.has('mklng') || params.has('mkicon');
  if (!requested) return { requested: false, marker: null, error: null, warning: null };

  const lat = finiteParam(params, 'mklat');
  const lng = finiteParam(params, 'mklng');
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      requested: true,
      marker: null,
      error: 'La chincheta requiere los parámetros mklat y mklng numéricos.',
      warning: null,
    };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      requested: true,
      marker: null,
      error: 'Las coordenadas de la chincheta están fuera del rango permitido.',
      warning: null,
    };
  }

  const icon = resolveUrlMarkerIcon(params.get('mkicon'), pageHref);
  return {
    requested: true,
    marker: { lat, lng, iconUrl: icon.url },
    error: null,
    warning: icon.fallback
      ? 'Se ignoró mkicon porque solo se permiten alias conocidos o imágenes locales bajo /icons/.'
      : null,
  };
}
