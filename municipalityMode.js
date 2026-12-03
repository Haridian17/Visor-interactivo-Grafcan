
const MUNICIPALITY_CODE = /^(?:35|38)\d{3}$/;

export class MunicipalityLoadError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'MunicipalityLoadError';
    this.code = code;
  }
}

export function getMunicipalityRequest(search = location.search) {
  const params = new URLSearchParams(search);
  const raw = (params.get('cmun') ?? params.get('mun'))?.trim() || '';
  if (!raw) return { requested: false, code: null, error: null };
  if (!MUNICIPALITY_CODE.test(raw)) {
    return { requested: true, code: null, error: 'El código municipal debe tener cinco cifras y comenzar por 35 o 38.' };
  }
  return { requested: true, code: raw, error: null };
}

export function getMunicipalityCodeFromUrl(search = location.search) {
  return getMunicipalityRequest(search).code;
}

export async function loadMunicipality(code, fetchImpl = fetch) {
  if (!MUNICIPALITY_CODE.test(code || '')) return null;
  try {
    const response = await fetchImpl('/data/municipios.json', { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const catalog = await response.json();
    const municipality = catalog?.municipalities?.[code];
    if (!municipality) throw new MunicipalityLoadError(code, `No existe el municipio ${code} en el catálogo local.`);
    const bbox = municipality.bbox;
    if (!Array.isArray(bbox) || bbox.length !== 4 || bbox.some((value) => !Number.isFinite(value)) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) {
      throw new MunicipalityLoadError(code, `El municipio ${code} no tiene una extensión válida.`);
    }
    return { ...municipality, crs: municipality.crs || catalog.crs || 'EPSG:32628' };
  } catch (error) {
    if (error instanceof MunicipalityLoadError) throw error;
    throw new MunicipalityLoadError(code, `No se pudo cargar el catálogo municipal para ${code}.`, error);
  }
}

function containsBaseMap(nodes) {
  return nodes.some((node) => {
    if (!node || typeof node !== 'object') return false;
    if (node.isBase === true || node.base === true) return true;
    if (!Array.isArray(node.children)) return false;
    return (node.id === 'mapas_base' && node.children.length > 0) || containsBaseMap(node.children);
  });
}

export function selectServices({ externalServices, municipality, baseServices }) {
  if (Array.isArray(externalServices)) {
    if (containsBaseMap(externalServices)) return externalServices;
    const defaultBaseMaps = baseServices.filter((node) => containsBaseMap([node]));
    return [...structuredClone(defaultBaseMaps), ...externalServices];
  }
  if (municipality) return municipalityServices();
  return baseServices;
}

export function municipalityServices() {
  return [
    {
      id: 'mapas_base_municipio',
      name: 'Mapas base',
      type: 'folder',
      expanded: true,
      children: [
        {
          id: 'MUN_BASE_ORTO',
          name: 'Ortofoto',
          type: 'wmts',
          url: 'https://idecan3.grafcan.es/idecanarias/wmts?',
          layer: 'WMS_Ortofoto',
          matrixSet: 'EPSG:3857',
          format: 'image/jpeg',
          visible: true,
          opacity: 1,
          isBase: true,
          info: false
        }
      ]
    },
    {
      id: 'CAB_TF',
      name: 'Capas del Cabildo de TF',
      type: 'folder',
      expanded: true,
      children: [
        {
          id: 'est_temp',
          name: 'Temperatura (ºC)',
          type: 'wms',
          url: 'https://idecan2.grafcan.es/ServicioWMS/Meteo?',
          layers: 'meteo_temp',
          singleTile: true
        }
      ]
    }
  ];
}
