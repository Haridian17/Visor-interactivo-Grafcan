import 'ol/ol.css';
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import { defaults as defaultControls, ScaleLine, Attribution, Zoom } from 'ol/control.js';
import { fromLonLat, get as getProj } from 'ol/proj.js';
import proj4 from 'proj4';
import { register } from 'ol/proj/proj4';
import { crs } from './services.js';

export function ensureProjection(code) {
  if (getProj(code)) return;
  if (code === 'EPSG:32628') {
    proj4.defs('EPSG:32628', '+proj=utm +zone=28 +datum=WGS84 +units=m +no_defs +type=crs');
  } else if (code === 'EPSG:25828') {
    proj4.defs('EPSG:25828', '+proj=utm +zone=28 +datum=ETRS89 +units=m +no_defs +type=crs');
  }
  register(proj4);
}

export function initMap(targetId = 'map', crsConfig = {}) {
  const viewCode = typeof crsConfig.view === 'string' ? crsConfig.view : crs.view;
  ensureProjection(viewCode);

  const viewProj = getProj(viewCode) || getProj('EPSG:3857');

  return new Map({
    target: targetId,
    controls: defaultControls({ attribution: false }).extend([
      new Zoom(),
      new ScaleLine(),
      new Attribution({ collapsible: true }),
    ]),
    view: new View({
      projection: viewProj,
      center: fromLonLat([-16.29, 28.45], viewProj), // Canarias approx
      zoom: 8,
      minZoom: 4,
      maxZoom: 19,
    }),
  });
}

