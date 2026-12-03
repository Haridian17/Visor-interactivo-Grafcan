import './styles/tailwind.css';
import { ensureProjection, initMap } from './map/initMap.js';
import { services as baseServices, withExternalLayer } from './map/services.js';
import { buildLayersFromServices } from './map/layers.js';
import { buildPanel } from './map/controls.js';
import { fromLonLat, transform, transformExtent } from 'ol/proj.js';
import { loadExternalConfig } from './map/configLoader.js';
import { getExternalNodeFromLegacyAsync } from './map/urlExternal.js';
import { createUrlMarkerLayer } from './map/urlMarker.js';
import { getUrlMarkerRequest, getViewFromUrl } from './map/urlState.js';
import {
  getMunicipalityCodeFromUrl,
  getMunicipalityRequest,
  loadMunicipality,
  selectServices,
} from './map/municipalityMode.js';

import { setupLogo } from './map/logo.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import KML from 'ol/format/KML.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { Icon, Style } from 'ol/style.js';

function fitWhenMapIsReady(extent, options = {}) {
  const applyFit = () => {
    map.updateSize();
    const size = map.getSize();
    if (!size || size[0] < 2 || size[1] < 2) return false;
    map.getView().fit(extent, { size, padding: [28, 28, 28, 28], ...options });
    return true;
  };

  if (!applyFit()) {
    requestAnimationFrame(() => {
      if (!applyFit()) setTimeout(applyFit, 100);
    });
  }
}

function showStartupNotice(message) {
  const notice = document.createElement('div');
  notice.setAttribute('role', 'alert');
  notice.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:20000;max-width:min(680px,calc(100% - 32px));padding:12px 42px 12px 16px;border:1px solid #fda4af;border-radius:10px;background:#fff1f2;color:#9f1239;box-shadow:0 8px 30px rgba(15,23,42,.22);font:600 14px/1.4 system-ui,sans-serif';
  notice.textContent = message;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Cerrar aviso');
  close.style.cssText = 'position:absolute;right:12px;top:7px;border:0;background:transparent;color:inherit;font-size:24px;cursor:pointer';
  close.addEventListener('click', () => notice.remove());
  notice.appendChild(close);
  document.body.appendChild(notice);
}

const app = document.getElementById('app');
app.innerHTML = `<div id="map" class="w-screen h-screen rounded-2xl"></div>`;
let map;

(async function init() {
  const municipalityRequest = getMunicipalityRequest();
  const municipalityCode = getMunicipalityCodeFromUrl();
  const externalConfigPromise = loadExternalConfig();
  let municipality = null;
  if (municipalityRequest.error) {
    showStartupNotice(municipalityRequest.error);
  } else if (municipalityCode) {
    try {
      municipality = await loadMunicipality(municipalityCode);
    } catch (error) {
      console.error(error);
      showStartupNotice(error.message);
    }
  }
  const externalCfg = await externalConfigPromise;
  let legacyNode = null;
  if (!externalCfg?.services) {
    try {
      legacyNode = await getExternalNodeFromLegacyAsync();
    } catch (error) {
      console.error(error);
      showStartupNotice(error.message);
    }
  }
  const activeCrs = externalCfg?.crs ?? {};
  map = initMap('map', activeCrs);

  const selectedServices = selectServices({ externalServices: externalCfg?.services, municipality, baseServices });
  const services = withExternalLayer(selectedServices, legacyNode);
  if (municipality) document.title = `Visor de ${municipality.name}`;

  const ui = externalCfg?.ui ?? {};
  const qs = new URLSearchParams(location.search);
  const parseBool = (v) => typeof v === 'string' && /^(1|true|yes|on)$/i.test(v);

  const qSearch = qs.get('search');
  const searchEnabled = qSearch != null ? parseBool(qSearch) : (ui.search !== false);

  const qLegend = qs.get('legend');
  const legendEnabled = qLegend != null ? parseBool(qLegend) : (ui.legend !== false);

  const viewProj = map.getView().getProjection();
  const { layers, index } = buildLayersFromServices(services, viewProj);
  
  layers.slice().forEach((l) => map.addLayer(l));

  const markerRequest = getUrlMarkerRequest(location.search, location.href);
  if (markerRequest.error) {
    showStartupNotice(markerRequest.error);
  } else if (markerRequest.marker) {
    map.addLayer(createUrlMarkerLayer(markerRequest.marker, viewProj));
  }
  if (markerRequest.warning) console.warn(markerRequest.warning);

  const mouseOver = ui['mouse-over'] ?? false;
  const panelApi = buildPanel({
    map,
    services,
    layerIndex: index,
    searchEnabled,
    legendEnabled,
    mouseOver,
    searchExtent: municipality ? { bbox: municipality.bbox, crs: municipality.crs } : null,
    searchCrs: activeCrs.searchCrs,
  });

  // API pública histórica: se mantiene para las integraciones existentes.
  window.IDECanarias_Info = panelApi.setInfoEnabled;
  window.IDECanarias_KML = (_mapRef, href, minZoom = 5, maxZoom = 20) => {
    const source = new VectorSource({
      url: href,
      format: new KML({ extractStyles: true }),
    });
    const layer = new VectorLayer({ source, minZoom, maxZoom });
    map.addLayer(layer);
    return layer;
  };
  window.IDECanarias_CrearMarkers = (
    infoArray,
    iconUrl = 'https://visor.grafcan.es/resources/markers/01.png',
  ) => {
    const source = new VectorSource();
    const layer = new VectorLayer({ source });
    layer.setStyle(new Style({ image: new Icon({ src: iconUrl, anchor: [0.5, 1] }) }));
    for (const [x, y, html] of infoArray || []) {
      source.addFeature(new Feature({ geometry: new Point([Number(x), Number(y)]), html }));
    }
    map.addLayer(layer);
    return layer;
  };


  const v = getViewFromUrl();
  if (v) {
    const view = map.getView();
    let center;
    if (v.srid && !/^(?:EPSG:4326|CRS:84)$/i.test(v.srid)) {
      try {
        ensureProjection(v.srid);
        center = transform([v.lng, v.lat], v.srid, view.getProjection());
      } catch (error) {
        console.warn(`No se pudo aplicar el sistema de referencia ${v.srid}; se usará EPSG:4326.`, error);
      }
    }
    center ??= fromLonLat([v.lng, v.lat], view.getProjection());
    view.setCenter(center);
    if (Number.isFinite(v.zoom)) view.setZoom(v.zoom);
  } else if (municipality) {
    ensureProjection(municipality.crs);
    const extent = transformExtent(municipality.bbox, municipality.crs, map.getView().getProjection());
    fitWhenMapIsReady(extent, { maxZoom: 16 });
  } else {
    const view = map.getView();
    view.setCenter(fromLonLat([-16.29, 28.45], view.getProjection()));
    view.setResolution(700);
  }


  const qso = new URLSearchParams(location.search);
  const uiLogo = externalCfg?.ui?.logo ?? {};
  const logoConfig = {
    position: 'bottom-right',
    width: 120,
    margin: 12,
    ...uiLogo,
    ...(qso.get('logo') ? { src: qso.get('logo') } : {}),
    ...(qso.get('logoPos') ? { position: qso.get('logoPos') } : {}),
    ...(qso.get('logoW') ? { width: isNaN(qso.get('logoW')) ? qs.get('logoW') : Number(qs.get('logoW')) } : {}),
    ...(qso.get('logoH') ? { height: isNaN(qso.get('logoH')) ? qs.get('logoH') : Number(qs.get('logoH')) } : {}),
    ...(qso.get('logoHref') ? { href: qso.get('logoHref') } : {}),
    ...(qso.get('logoOpacity') ? { opacity: Number(qso.get('logoOpacity')) } : {}),
  };

setupLogo({ mapTargetId: 'map', ...logoConfig });

 if (municipality?.shield) {
   setupLogo({
     mapTargetId: 'map',
     src: municipality.shield,
     alt: `Escudo de ${municipality.name}`,
     position: 'bottom-center',
     width: 64,
     margin: 14,
   });
 }

 console.log('Visor moderno listo (?config=, ?cmun= y parámetros de vista/interfaz).');
})();
