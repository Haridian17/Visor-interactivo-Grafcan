// src/map/layers.js
import TileLayer from 'ol/layer/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import ImageLayer from 'ol/layer/Image.js';

import TileWMS from 'ol/source/TileWMS.js';
import ImageWMS from 'ol/source/ImageWMS.js';
import WMTS, { optionsFromCapabilities } from 'ol/source/WMTS.js';
import VectorSource from 'ol/source/Vector.js';

import WMTSCapabilities from 'ol/format/WMTSCapabilities.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import KML from 'ol/format/KML.js';

import { Style, Stroke, Fill, Circle as CircleStyle } from 'ol/style.js';
import { crs } from './services.js';

function makeVectorStyle(node) {
  const s = node?.style || {};
  return new Style({
    image: new CircleStyle({
      radius: Number(s.radius ?? 5),
      fill: new Fill({ color: s.pointFill || '#3b82f6' }),
      stroke: new Stroke({ color: s.pointStroke || '#fff', width: 1 }),
    }),
    stroke: new Stroke({ color: s.stroke || '#1f2937', width: Number(s.width ?? 2) }),
    fill: new Fill({ color: s.fill || 'rgba(31,41,55,0.15)' }),
  });
}

/* ---------- KMZ: compatibilidad histórica ---------- */
let JSZipPromise = null;
async function getJSZip() {
  if (!JSZipPromise) {
    JSZipPromise = import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm').then((module) => module.default);
  }
  return JSZipPromise;
}

function createKmzSource(node, viewProj) {
  const source = new VectorSource();
  source.setLoader(async () => {
    try {
      const response = await fetch(node.url, { mode: 'cors' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const zip = await (await getJSZip()).loadAsync(await response.arrayBuffer());
      const kmlName = Object.keys(zip.files).find((name) => name.toLowerCase().endsWith('.kml'));
      if (!kmlName) throw new Error('El KMZ no contiene ningún archivo KML.');
      const format = new KML({ extractStyles: !node.style });
      source.addFeatures(format.readFeatures(await zip.files[kmlName].async('text'), {
        dataProjection: node.dataCrs || 'EPSG:4326',
        featureProjection: viewProj || crs.view || 'EPSG:3857',
      }));
    } catch (error) {
      console.error('Error KMZ:', error);
    }
  });
  return source;
}


/* ---------- KML / GeoJSON por URL con reproyección ---------- */
function createVectorSourceFromUrl(node, viewProj) {
  const fmt = (node.format || node.type || '').toLowerCase();
  const isKml = fmt === 'kml';
  const dataProj = node.dataCrs || 'EPSG:4326';

  const format = isKml ? new KML({ extractStyles: !node.style }) : new GeoJSON();
  const src = new VectorSource();

  src.setLoader(async () => {
    try {
      const resp = await fetch(node.url, { mode: 'cors' });
      if (!resp.ok) return;

      const raw = isKml ? await resp.text() : await resp.json();
      const feats = format.readFeatures(raw, {
        dataProjection: dataProj,
        featureProjection: viewProj || crs.view || 'EPSG:3857',
      });
      src.addFeatures(feats);
    } catch (e) {
      console.warn('Vector URL load failed:', node.url, e);
    }
  });

  return src;
}

/* ---------- Creador de capas por nodo ---------- */
function createLayerFromNode(node, viewProj) {
  const kind = (node.format || node.type || '').toLowerCase();

  // Vector por URL: type 'vector' o formatos explícitos
  if (node.type === 'vector' || ['geojson', 'kml', 'kmz'].includes(kind)) {
    const source = kind === 'kmz'
      ? createKmzSource(node, viewProj)
      : createVectorSourceFromUrl(node, viewProj);
    if (!source) return null;

    const layer = new VectorLayer({
      source,
      visible: node.visible !== false,
      opacity: node.opacity ?? 1,
      style: node.style ? makeVectorStyle(node) : undefined,
      minZoom: node.minZoom ?? undefined,
      maxZoom: node.maxZoom ?? undefined,
    });

    layer.set('id', node.id || node.name || node.url);
    layer.set('node', node);
    if (node.base === true || node.isBase === true) layer.setZIndex(-10000);
    return layer;
  }

  // WMS (tiled + infoSource para GetFeatureInfo)
  if (node.type === 'wms') {
    const version = node.version || '1.3.0';
    const serverType = node.serverType || 'mapserver';

    const commonParams = {
      LAYERS: node.layers,
      FORMAT: node.format || 'image/png',
      TRANSPARENT: true,
      VERSION: version,
    };
    if (!node.singleTile) commonParams.TILED = true;

    const sourceOpts = {
      url: node.url,
      params: commonParams,
      serverType,
      crossOrigin: 'anonymous',
      ratio: node.singleTile ? 1 : undefined,
    };
    if (node.proxyBaseUrl) {
      const assignProxyUrl = (imageLike, sourceUrl) => {
        imageLike.getImage().src = node.proxyBaseUrl + encodeURIComponent(sourceUrl);
      };
      if (node.singleTile) sourceOpts.imageLoadFunction = assignProxyUrl;
      else sourceOpts.tileLoadFunction = assignProxyUrl;
    }
    const source = node.singleTile ? new ImageWMS(sourceOpts) : new TileWMS(sourceOpts);
    const LayerClass = node.singleTile ? ImageLayer : TileLayer;

    const layer = new LayerClass({
      source,
      visible: node.visible ?? true,
      opacity: node.opacity ?? 1,
    });

    const id = node.id || node.layers;
    layer.set('id', id);
    layer.set('node', node);

    if (node.base === true || node.isBase === true || id === 'ORTOFOTO_BASE') layer.setZIndex(-10000);

    // Fuente separada para Info (no tiled)
    const infoParams = { ...commonParams, TILED: undefined };
    if (node.queryLayers) infoParams.LAYERS = node.queryLayers;
    const infoOpts = {
      url: node.infoUrl || node.url,
      params: infoParams,
      serverType,
      crossOrigin: 'anonymous',
      ratio: 1,
    };
    if (node.proxyBaseUrl) {
      infoOpts.imageLoadFunction = (image, sourceUrl) => {
        image.getImage().src = node.proxyBaseUrl + encodeURIComponent(sourceUrl);
      };
    }
    const infoSource = new ImageWMS(infoOpts);
    layer.set('infoSource', infoSource);

    return layer;
  }

  // WMTS
  if (node.type === 'wmts') {
    const layer = new TileLayer({
      visible: node.visible ?? true,
      opacity: node.opacity ?? 1,
    });

    const id = node.id || node.layer;
    layer.set('id', id);
    layer.set('node', node);
    if (node.base === true || node.isBase === true || id === 'ORTOFOTO_BASE') layer.setZIndex(-10000);

    // Una URL WMS de consulta puede hacer consultable un fondo WMTS.
    if (node.infoUrl) {
      const infoOpts = {
        url: node.infoUrl,
        params: {
          LAYERS: node.queryLayers || node.layers || node.layer,
          FORMAT: 'image/png',
          TRANSPARENT: true,
          VERSION: '1.3.0',
        },
        serverType: 'mapserver',
        crossOrigin: 'anonymous',
        ratio: 1,
      };
      if (node.proxyBaseUrl) {
        infoOpts.imageLoadFunction = (image, sourceUrl) => {
          image.getImage().src = node.proxyBaseUrl + encodeURIComponent(sourceUrl);
        };
      }
      const infoSource = new ImageWMS(infoOpts);
      layer.set('infoSource', infoSource);
    }

    const capsUrl = `${node.url}${node.url.includes('?') ? '&' : '?'}SERVICE=WMTS&REQUEST=GetCapabilities`;

    fetch(capsUrl)
      .then((r) => r.text())
      .then((txt) => new WMTSCapabilities().read(txt))
      .then((caps) => {
        const opts = optionsFromCapabilities(caps, {
          layer: node.layer,
          matrixSet: node.matrixSet || 'EPSG:3857',
        });
        if (opts) {
          if (node.format && !opts.format) opts.format = node.format;
          if (node.proxyBaseUrl) {
            opts.tileLoadFunction = (tile, sourceUrl) => {
              tile.getImage().src = node.proxyBaseUrl + encodeURIComponent(sourceUrl);
            };
          }
          layer.setSource(new WMTS(opts));
        }
      })
      .catch((err) => console.error('WMTS capabilities error for', id, err));

    return layer;
  }

  return null;
}

/* ---------- Builder principal ---------- */
export function buildLayersFromServices(servicesTree, viewProj) {
  const layers = [];
  const index = new Map();

  function addNode(node) {
    if (!node) return;

    if (node.children && Array.isArray(node.children)) {
      node.children.forEach(addNode);
      return;
    }

    const layer = createLayerFromNode(node, viewProj);
    if (!layer) return;

    const id = layer.get('id');

    // Prioridades históricas de los avisos fitosanitarios.
    if (id === 'AVISOS_PAPA_MILDIU') layer.setZIndex(10);
    else if (id === 'AVISOS_VID_BOTRYTIS') layer.setZIndex(11);
    else if (id === 'AVISOS_VID_MILDIU') layer.setZIndex(12);
    else if (id === 'AVISOS_VID_OIDIO') layer.setZIndex(13);

    layers.push(layer);
    index.set(id, layer);
  }

  servicesTree.forEach(addNode);
  return { layers, index };
}
