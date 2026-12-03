export const crs = {
  view: 'EPSG:32628',
  searchCrs: 'EPSG:4326',
  lonlat: 'EPSG:4326',
  web: 'EPSG:3857',
  utm: { code: 'EPSG:32628', zone: 28, hemisphere: 'N' },
  searchScale: 8000,
};

export const services = [
{
  id: "mapas_base",
  name: "Mapas Base",
  type: "folder",
  expanded: true,
  children: [
    {
      id: "BASE_ORTO_WMTS",
      name: "Ortofoto (IDECanarias)",
      type: "wmts",
      url: "https://idecan3.grafcan.es/idecanarias/wmts?",
      layer: "WMS_Ortofoto",
      matrixSet: "EPSG:3857",
      format: "image/jpeg",
      visible: true, 
      opacity: 1,
      isBase: true, 
      info: false
    },
    {
      id: "BASE_MTI_WMTS",
      name: "Mapa Topográfico Integrado (IDECanarias)",
      type: "wmts",
      url: "https://idecan3.grafcan.es/idecanarias/wmts?",
      layer: "WMS_MTI",
      matrixSet: "EPSG:3857",
      format: "image/png",
      visible: false,
      opacity: 1,
      isBase: true, 
      info: false
    },
    {
      id: "BASE_CA_WMTS",
      name: "Callejero (IDECanarias)",
      type: "wmts",
      url: "https://idecan3.grafcan.es/idecanarias/wmts?",
      layer: "WMS_CA",
      matrixSet: "EPSG:3857",
      format: "image/png",
      visible: false,
      opacity: 1,
      isBase: true, 
      info: false
    }
  ]
},
];

export function withExternalLayer(servicesTree, externalNode) {
  if (!externalNode) return servicesTree;
  const clone = structuredClone(servicesTree);
  const slot = clone.find((node) => node.id === 'EXTERNAL_SLOT' && node.type === 'folder');
  if (slot) {
    slot.children ||= [];
    slot.children.push(externalNode);
  } else {
    clone.push(externalNode);
  }
  return clone.reverse();
}

