// src/map/search.js
// Búsqueda de topónimos de GRAFCAN (ver searchService.js):
// - Assume search returns EPSG:4326 unless the active JSON config says otherwise
// - Transform to map view CRS using OL/proj (proj registered in initMap)
// - Keep results open, draw markers
// - On click: center on the marker geometry (no re-projection or zoom math)

import { transform } from 'ol/proj.js';
import { containsCoordinate } from 'ol/extent.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { Icon, Style } from 'ol/style.js';
import { fetchToponyms } from './searchService.js';

const RESULT_LIMIT = 100;
// El servicio ignora el código municipal: se piden más resultados y se
// filtran por la extensión del municipio para no quedarse sin coincidencias.
const EXTENT_FETCH_LIMIT = 1000;
const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;
const REQUEST_TIMEOUT_MS = 12000;

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function withinExtent(item, extent, searchCrs) {
  if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) return false;
  return containsCoordinate(extent.bbox, transform([item.x, item.y], searchCrs, extent.crs));
}

const parseNum = (v) => typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(',', '.').replace(/[^\d.\-+eE]/g, ''));

function normalizeItem(row) {
  return {
    id: String(row.id ?? row.ID ?? ''),
    name: String(row.nombre ?? row.descripcion ?? row.desc ?? '').replace(/<\/?b>/gi, ''),
    desc: String(row.descripcion ?? row.desc ?? '').replace(/<\/?b>/gi, ''),
    clas: String(row.clasificacion ?? row.clas ?? row.clase ?? ''),
    loc: String(row.localizacion ?? row.local ?? row.loc ?? ''),
    x: parseNum(row.x ?? row.lon ?? row.long ?? row.lng ?? row.longitude),
    y: parseNum(row.y ?? row.lat ?? row.latitude),
  };
}

function toViewCoord(x, y, map, searchCrs) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const viewCode = map.getView().getProjection().getCode();
  return transform([x, y], searchCrs, viewCode);
}

function pinSvgUri(color, w, h) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="${w}" height="${h}">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 9 12 24 12 24S24 21 24 12C24 5.37 18.63 0 12 0z"
          fill="${color}" stroke="white" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="4.5" fill="white" fill-opacity="0.9"/>
  </svg>`;
  return 'data:image/svg+xml;base64,' + btoa(svg);
}

function ensureSearchLayer(map) {
  if (map.__searchLayer) return map.__searchLayer;
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    style: f => {
      const selected = f.get('selected');
      const color = selected ? '#2563eb' : '#f97316';
      const w = selected ? 30 : 22;
      const h = selected ? 45 : 33;
      return new Style({
        image: new Icon({
          src: pinSvgUri(color, w, h),
          anchor: [0.5, 1],
          anchorXUnits: 'fraction',
          anchorYUnits: 'fraction',
        })
      });
    },
    zIndex: 999
  });
  map.addLayer(layer);
  map.__searchLayer = layer;
  return layer;
}

function getFeatureForIndex(source, idx) {
  const feats = source.getFeatures();
  for (let i = 0; i < feats.length; i++) {
    if (feats[i].get('idx') === idx) return feats[i];
  }
  return null;
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }


// searchExtent: { bbox: [minX, minY, maxX, maxY], crs } limita los resultados
// (modo municipal). Sin él se busca en todo Canarias.
export function setupSearch({ map, container, onPick, searchExtent = null, searchCrs = 'EPSG:4326' }) {
  const input = container.querySelector('#search');
  const resultsBox = container.querySelector('#results');
  const countBox = container.querySelector('#search-count');
  if (!input || !resultsBox) return;

  const layer = ensureSearchLayer(map);
  const src = layer.getSource();

  let lastItems = [];
  let selectedIndex = -1;
  let searchSequence = 0;

  const showResults = () => { resultsBox.style.display = 'block'; };
  const hideResults = () => { resultsBox.style.display = 'none'; };
  const clearCount = () => { if (countBox) countBox.textContent = ''; };
  const updateCount = (count) => {
    if (!countBox) return;
    const number = document.createElement('strong');
    number.className = 'pf-search-count-number';
    number.textContent = String(count);
    const label = count === 1 ? ' coincidencia encontrada.' : ' coincidencias encontradas.';
    countBox.replaceChildren(number, document.createTextNode(label));
  };
  const clearResults = () => {
    resultsBox.innerHTML = '';
    hideResults();
    clearCount();
    src.clear();
    lastItems = [];
    selectedIndex = -1;
  };

  function renderMarkers(items) {
    src.clear();
    items.forEach((it, idx) => {
      const coord = toViewCoord(it.x, it.y, map, searchCrs);
      if (!coord) return;
      const f = new Feature({ geometry: new Point(coord) });
      f.set('idx', idx);
      f.set('selected', idx === selectedIndex);
      src.addFeature(f);
    });
    layer.changed();
  }

  function markSelected(idx) {
    src.getFeatures().forEach(f => f.set('selected', f.get('idx') === idx));
    layer.changed();
  }

  function setSelected(idx) {
    selectedIndex = idx;

    const feat = getFeatureForIndex(src, idx);
    if (!feat) return;
    const geom = feat.getGeometry();
    if (!geom) return;
    const coord = geom.getCoordinates();

    const it = lastItems[idx];
    if (typeof onPick === 'function') {
      onPick({
        coordView: coord,
        coord4326: [it.x, it.y],
        viewCrs: map.getView().getProjection().getCode(),
        searchCrs,
      });
    }

    const size = map.getSize();
    if (size) {
      map.getView().fit(geom, { size, padding: [60, 60, 60, 60], maxZoom: 17, duration: 250 });
    }

    markSelected(idx);
  }

  function renderList(items) {
    lastItems = items.slice();
    if (!items.length) {
      resultsBox.innerHTML = `<div class="px-3 py-2 text-slate-500">Sin resultados</div>`;
      showResults(); src.clear(); return;
    }

    resultsBox.innerHTML = items.map((it, i) => {
      const meta = [it.clas, it.loc].filter(Boolean).join(' · ');
      return `
        <div class="px-3 py-2 hover:bg-brand-50 cursor-pointer ${i === selectedIndex ? 'bg-brand-100 text-brand-900' : ''}" data-idx="${i}" role="option" aria-selected="${i === selectedIndex}">
          <div class="text-sm font-medium ${i === selectedIndex ? 'text-brand-900' : 'text-slate-800'}">${escapeHtml(it.name || '(sin nombre)')}</div>
          ${meta ? `<div class="text-xs ${i === selectedIndex ? 'text-brand-700' : 'text-slate-500'}">${escapeHtml(meta)}</div>` : ''}
        </div>`;
    }).join('');

    showResults();
    renderMarkers(items);

    Array.from(resultsBox.children).forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-idx'));
        setSelected(idx);
        updateActiveUI(idx);
      });
    });
  }

  function updateActiveUI(idx) {
    selectedIndex = idx;
    Array.from(resultsBox.children).forEach((c, i) => {
      const active = i === idx;
      c.classList.toggle('bg-brand-100', active);

      const title = c.querySelector('.text-sm');
      const meta = c.querySelector('.text-xs');
      if (title) {
        title.classList.toggle('text-brand-900', active);
        title.classList.toggle('text-slate-800', !active);
      }
      if (meta) {
        meta.classList.toggle('text-brand-700', active);
        meta.classList.toggle('text-slate-500', !active);
      }

      c.setAttribute('aria-selected', String(active));
      if (active) c.scrollIntoView({ block: 'nearest' });
    });
  }

  let activeRequest = null;

  async function doSearch(q) {
    const term = q.trim();
    const sequence = ++searchSequence;
    activeRequest?.abort();
    activeRequest = null;
    if (term.length < MIN_CHARS) { clearResults(); return; }

    const controller = new AbortController();
    activeRequest = controller;
    const timeout = setTimeout(() => controller.abort(new Error('Tiempo de espera agotado')), REQUEST_TIMEOUT_MS);

    try {
      const rows = await fetchToponyms(term, {
        pageSize: searchExtent ? EXTENT_FETCH_LIMIT : RESULT_LIMIT,
        signal: controller.signal,
      });
      if (sequence !== searchSequence) return;
      let items = rows.map(normalizeItem);
      if (searchExtent) {
        items = items.filter((it) => withinExtent(it, searchExtent, searchCrs)).slice(0, RESULT_LIMIT);
      }
      selectedIndex = -1;
      updateCount(items.length);
      renderList(items);
    } catch (e) {
      if (sequence !== searchSequence) return;
      console.error('La búsqueda de topónimos falló:', e);
      clearCount();
      resultsBox.innerHTML = `<div class="px-3 py-2 text-rose-600">Error al buscar</div>`;
      showResults();
      src.clear();
    } finally {
      clearTimeout(timeout);
      if (activeRequest === controller) activeRequest = null;
    }
  }


  const debounced = debounce(doSearch, DEBOUNCE_MS);
  input.addEventListener('input', () => {
    debounced(input.value);
    selectedIndex = -1;
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0) {
        setSelected(selectedIndex);
        hideResults();
      } else {
        doSearch(input.value);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (lastItems.length > 0) {
        selectedIndex = (selectedIndex + 1) % lastItems.length;
        updateActiveUI(selectedIndex);
        showResults();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (lastItems.length > 0) {
        selectedIndex = (selectedIndex - 1 + lastItems.length) % lastItems.length;
        updateActiveUI(selectedIndex);
        showResults();
      }
    } else if (e.key === 'Escape') {
      if (resultsBox.style.display !== 'none') {
        e.stopPropagation();
        hideResults();
      } else if (!input.value) {
        // Clear everything if input is already empty
      }
    }
  });

  input.addEventListener('focus', () => {
    if (lastItems.length > 0) showResults();
  });
}

