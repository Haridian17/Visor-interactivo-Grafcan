// control.js
import { setupSearch } from './search.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Overlay from 'ol/Overlay.js';
import { Style, Stroke, Fill, Circle as CircleStyle } from 'ol/style.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';

/* Compact, neutral SVG icons */
const Icon = {
  caret: (open) =>
    `<svg class="w-3.5 h-3.5 text-slate-600" viewBox="0 0 20 20" aria-hidden="true">
      <path d="${open ? 'M6 8l4 4 4-4' : 'M8 6l4 4-4 4'}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
     </svg>`,
  folder:
    `<svg class="w-4 h-4 text-slate-500" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7.5h6l2 2H20a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 20 19.5H6A1.5 1.5 0 0 1 4.5 18V7.5Z"
            fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
     </svg>`,
  wms:
    `<svg class="w-4 h-4 text-blue-600" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="6" width="16" height="12" rx="2" ry="2" fill="none" stroke="currentColor" stroke-width="1.4"/>
      <path d="M4 12h16M10 6v12" stroke="currentColor" stroke-width="1" opacity=".6"/>
     </svg>`,
  wmts:
    `<svg class="w-4 h-4 text-indigo-600" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/>
      <path d="M3 10h18M3 14h18M8 5v14M16 5v14" stroke="currentColor" stroke-width="1" opacity=".7"/>
     </svg>`,
  xyz:
    `<svg class="w-4 h-4 text-cyan-600" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="6" width="16" height="12" rx="2" ry="2" fill="none" stroke="currentColor" stroke-width="1.4"/>
      <path d="M4 12h8" stroke="currentColor" stroke-width="1.4"/>
     </svg>`,
  shp:
    `<svg class="w-4 h-4 text-emerald-600" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 8l6-3 8 3v8l-8 4-6-3z" fill="none" stroke="currentColor" stroke-width="1.4"/>
     </svg>`,
  kml:
    `<svg class="w-4 h-4 text-rose-600" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 21s6-5.5 6-10a6 6 0 1 0-12 0c0 4.5 6 10 6 10z" fill="none" stroke="currentColor" stroke-width="1.4"/>
     </svg>`,
  geojson:
    `<svg class="w-4 h-4 text-amber-600" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8h16M4 16h16M8 4v16M16 4v16" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".7"/>
      <rect x="5" y="5" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"/>
     </svg>`,
};

function iconFor(node) {
  const t = (node.iconType || node.type || '').toLowerCase();
  return Icon[t] || Icon.wms;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/* ---------- Helpers GFI (WMS + vector) ---------- */
function buildWmsInfoUrl({ layer, map, coordinate, infoFormat = 'text/html' }) {
  const infoSource = layer.get('infoSource');
  if (!infoSource) return null;
  const node = layer.get('node') || {};
  const view = map.getView();
  const res = view.getResolution();
  const proj = view.getProjection();
  return infoSource.getFeatureInfoUrl(coordinate, res, proj, {
    INFO_FORMAT: infoFormat,
    FEATURE_COUNT: node.featureCount ?? 1,
  });
}

function htmlFromAttributes(_title, feats) {
  if (!feats || feats.length === 0) return `<div class="gfi-empty">Sin resultados.</div>`;
  const f = feats[0];
  const props = f.getProperties();
  delete props.geometry;
  const rows = Object.entries(props)
    .map(([k, v]) => `<tr><th>${k}</th><td>${v ?? ''}</td></tr>`)
    .join('');
  return `<table class="gfi-clean"><tbody>${rows}</tbody></table>`;
}

function sanitizePopupHTML(raw) {
  let html = String(raw ?? '');
  html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  html = html.replace(/<meta[^>]*>/gi, '');
  html = html.replace(/<title[\s\S]*?<\/title>/gi, '');
  return html;
}

function cleanServiceHTML(rawHtml, popup = {}) {
  if (popup.mode !== 'clean-html') return rawHtml;

  const sandbox = document.createElement('div');
  sandbox.innerHTML = sanitizePopupHTML(rawHtml || '');

  // Remove semantic headers/footers first, when services return modern HTML.
  if (popup.removeHeader) sandbox.querySelectorAll('header').forEach((n) => n.remove());
  if (popup.removeFooter) sandbox.querySelectorAll('footer').forEach((n) => n.remove());

  const nodes = Array.from(sandbox.querySelectorAll('table, p.titulo0, p.titulo1, p.titulo, p.valor'));

  const tableHasDataRows = (tbl) =>
    tbl.tagName === 'TABLE' && Array.from(tbl.querySelectorAll('tr')).some((tr) => tr.querySelectorAll('td').length >= 2);

  const tableLooksRule = (tbl) => {
    if (tbl.tagName !== 'TABLE') return false;
    const tds = tbl.querySelectorAll('td');
    const heightAttr = tbl.getAttribute('height') || (tds[0] && tds[0].getAttribute('height'));
    const hasBg = tbl.hasAttribute('bgcolor');
    const noText = (tbl.textContent || '').trim().length === 0;
    return !!(hasBg || heightAttr) && noText;
  };

  const header = [];
  const dataNodes = [];
  const footer = [];
  let inData = false;

  nodes.forEach((n) => {
    if (!inData) {
      if (n.tagName === 'TABLE' && tableHasDataRows(n)) {
        inData = true;
        dataNodes.push(n);
      } else if (n.tagName === 'P') {
        inData = true;
        dataNodes.push(n);
      } else {
        header.push(n);
      }
    } else {
      if (n.tagName === 'P' || (n.tagName === 'TABLE' && tableHasDataRows(n))) {
        dataNodes.push(n);
      } else if (n.tagName === 'TABLE') {
        if (n.querySelector('td.valor') || n.querySelector('img')) {
          dataNodes.push(n);
        } else {
          footer.push(n);
        }
      }
    }
  });

  if (popup.removeHeader) header.forEach((n) => n.remove());
  if (popup.removeFooter) footer.filter(tableLooksRule).forEach((n) => n.remove());

  return sandbox.innerHTML.trim() || sanitizePopupHTML(rawHtml);
}

function makeTabsHtml(panels) {
  const tabs = panels.map((p, i) =>
    `<button class="pf-tab" data-tab="${p.id}" role="tab" aria-controls="panel-${p.id}" aria-selected="${i === 0}">${p.title}</button>`
  ).join('');
  const bodies = panels.map((p, i) => {
    const escHtml = p.html.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const compactClass = p.compact ? ' pf-tabpanel-compact' : '';
    const iframeStyle = p.compact
      ? 'width:100%; height:1px; border:none; min-height:0; overflow:hidden;'
      : 'width:100%; height:100%; border:none; min-height:250px;';
    return `<section class="pf-tabpanel${compactClass} ${i === 0 ? 'active' : ''}" id="panel-${p.id}" data-panel="${p.id}" role="tabpanel">
      <iframe srcdoc="${escHtml}" style="${iframeStyle}"></iframe>
    </section>`;
  }).join('');
  return `<div class="pf-tabs" id="gfi-tabs" role="tablist">${tabs}</div><div class="pf-tabpanels" id="gfi-panels">${bodies}</div>`;
}

function getVisibleLayersInZOrder(layerIndex) {
  const arr = [];
  layerIndex.forEach(layer => { if (layer.getVisible()) arr.push(layer); });
  arr.sort((a, b) => (a.getZIndex() || 0) - (b.getZIndex() || 0));
  return arr;
}

async function fetchText(url) {
  try {
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) return null;
    const txt = await r.text();
    if (!txt || !txt.trim()) return null;

    if (/ServiceExceptionReport|Exception/i.test(txt)) return null;
    return txt;
  } catch { return null; }
}

function resizeCompactPopupIframes(root) {
  const iframes = root.querySelectorAll('.pf-single-popup-compact iframe, .pf-tabpanel-compact.active iframe');
  iframes.forEach((iframe) => {
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      iframe.style.height = '1px';
      const body = doc.body;
      const docEl = doc.documentElement;
      const bodyChildrenHeight = body
        ? Array.from(body.children).reduce((max, child) => {
            const rect = child.getBoundingClientRect();
            return Math.max(max, rect.bottom);
          }, 0)
        : 0;
      const height = Math.ceil(Math.max(
        bodyChildrenHeight,
        body?.offsetHeight || 0,
        docEl?.offsetHeight || 0
      ));
      if (height > 0) iframe.style.height = `${height + 16}px`;
    } catch {
      // srcdoc is same-origin, but keep the popup usable if a browser blocks access.
    }
  });
}

function scheduleCompactPopupResize(root, map, coordinate) {
  const resize = () => {
    resizeCompactPopupIframes(root);
    if (map.__gfiOverlay) map.__gfiOverlay.setPosition(coordinate);
  };
  requestAnimationFrame(resize);
  setTimeout(resize, 80);
}

function showMultiTabPopup(map, coordinate, panels, clickFeature) {

  let popup = document.getElementById('popup');
  if (!popup) {
    popup = document.createElement('div');
    popup.id = 'popup';
    popup.innerHTML = `
      <button id="popup-closer" title="Cerrar" aria-label="Cerrar">×</button>
      <div id="popup-content"></div>`;
    document.body.appendChild(popup);
  }

  if (!map.__gfiOverlay) {
    map.__gfiOverlay = new Overlay({
      element: popup,
      autoPan: true,
      autoPanAnimation: { duration: 250 },
    });
    map.addOverlay(map.__gfiOverlay);
  }

  const content = popup.querySelector('#popup-content');
  const compactPopup = Array.isArray(panels) && panels.some((panel) => panel.compact);
  popup.classList.toggle('popup-compact', compactPopup);
  if (!panels || panels.length === 0) {
    content.innerHTML = `<div class="pf-single-popup">No se encontró información en este punto.</div>`;
  } else if (panels.length === 1) {
    const escHtml = panels[0].html.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const iframeStyle = panels[0].compact
      ? 'width:100%; height:1px; border:none; min-height:0; overflow:hidden;'
      : 'width:100%; height:100%; border:none; min-height:250px;';
    content.innerHTML = `<div class="pf-single-popup${panels[0].compact ? ' pf-single-popup-compact' : ''}"><iframe srcdoc="${escHtml}" style="${iframeStyle}"></iframe></div>`;
  } else {
    content.innerHTML = makeTabsHtml(panels);

    const btns = [...content.querySelectorAll('.pf-tab')];
    const panes = [...content.querySelectorAll('.pf-tabpanel')];
    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-tab');
        btns.forEach(b => b.setAttribute('aria-selected', String(b === btn)));
        panes.forEach(p => p.classList.toggle('active', p.getAttribute('data-panel') === id));
        scheduleCompactPopupResize(content, map, coordinate);
      });
    });
  }

  map.__gfiOverlay.setPosition(coordinate);
  if (compactPopup) scheduleCompactPopupResize(content, map, coordinate);

  popup.querySelector('#popup-closer')?.addEventListener('click', () => {
    map.__gfiOverlay.setPosition(undefined);
    if (clickFeature) clickFeature.setGeometry(null); // Remove marker
  }, { once: true });
}

/* =================================================== */

export function buildPanel({ map, services, layerIndex, searchEnabled = true, legendEnabled = true, mouseOver = false, searchExtent = null, searchCrs = 'EPSG:4326' }) {
  let infoEnabled = true;
  const panel = el('div', 'pf-panel transition-transform');

  // --- Click Marker ---
  const _clickFeature = new Feature();
  const _clickLayer = new VectorLayer({
    source: new VectorSource({ features: [_clickFeature] }),
    zIndex: 10005,
    style: new Style({
      image: new CircleStyle({
        radius: 8,
        fill: new Fill({ color: '#dc2626' }),
        stroke: new Stroke({ color: 'white', width: 2 })
      })
    })
  });
  map.addLayer(_clickLayer);

  const searchBlock = `
    <div class="pf-sec">
      <div class="pf-sec-title">Búsqueda Geográfica</div>
        <div class="pf-search-row relative flex items-center">
          <span class="pf-search-ico absolute left-2.5" aria-hidden="true">🔎</span>
          <input id="search" class="pf-input pl-8 pr-8 w-full" placeholder="Calle, lugar, municipio..." aria-label="Buscar ubicación" />
          <button id="search-clear" class="absolute right-2 text-slate-400 hover:text-slate-600 hidden" title="Limpiar búsqueda" aria-label="Limpiar búsqueda">✕</button>
        </div>
      <div id="search-count" class="pf-search-count pf-muted pf-small" role="status" aria-live="polite"></div>
      <div id="results" class="pf-results"></div>
      <div class="pf-muted pf-small">Introduzca un término para buscar.</div>
    </div>
  `;

  const hasSearch = !!searchEnabled;
  const hasLegend = !!legendEnabled;

  panel.innerHTML = `
    <div class="pf-head">
      <button id="pf-collapse" class="pf-collapse-btn" title="Contraer/expandir panel" aria-label="Contraer/expandir panel">›</button>
      <div class="pf-tabs" role="tablist">
        <button class="pf-tab" id="tab-capas" role="tab" aria-selected="true" aria-controls="panel-capas">Contenido</button>
        ${hasLegend ? `<button class="pf-tab" id="tab-leyendas" role="tab" aria-selected="false" aria-controls="panel-leyendas">Leyenda</button>` : ``}
        ${hasSearch ? `<button class="pf-tab" id="tab-busqueda" role="tab" aria-selected="false" aria-controls="panel-busqueda">Búsqueda</button>` : ``}
      </div>
    </div>

    <div class="pf-tabpanels">
      <section id="panel-capas" class="pf-tabpanel active" role="tabpanel">
        <div class="pf-sec">
          <div class="pf-box">
            <ul id="pf-tree" class="pf-tree"></ul>
          </div>
        </div>
      </section>

      ${hasLegend ? `
      <section id="panel-leyendas" class="pf-tabpanel" role="tabpanel">
        <div id="pf-legend" class="pf-box pf-legend"></div>
      </section>` : ``}

      ${hasSearch ? `
      <section id="panel-busqueda" class="pf-tabpanel" role="tabpanel">
        ${searchBlock}
      </section>` : ``}
    </div>`;
  document.body.appendChild(panel);

  const collapseBtn = panel.querySelector('#pf-collapse');
  let collapsed = true;
  const applyCollapse = () => {
    if (collapsed) { panel.classList.add('pf-collapsed'); collapseBtn.textContent = '‹'; }
    else { panel.classList.remove('pf-collapsed'); collapseBtn.textContent = '›'; }
  };
  collapseBtn.addEventListener('click', () => { collapsed = !collapsed; applyCollapse(); });
  applyCollapse();

  const tabCapas = panel.querySelector('#tab-capas');
  const tabBusqueda = hasSearch ? panel.querySelector('#tab-busqueda') : null;
  const tabLeyendas = hasLegend ? panel.querySelector('#tab-leyendas') : null;

  const panelCapas = panel.querySelector('#panel-capas');
  const panelBusqueda = hasSearch ? panel.querySelector('#panel-busqueda') : null;
  const panelLeyendas = hasLegend ? panel.querySelector('#panel-leyendas') : null;

  let needsLegendUpdate = true;
  function setTab(which) {
    const isCapas = which === 'capas';
    const isBusqueda = which === 'busqueda';
    const isLeyendas = which === 'leyendas';

    tabCapas.setAttribute('aria-selected', String(isCapas));
    if (hasSearch) tabBusqueda.setAttribute('aria-selected', String(isBusqueda));
    if (hasLegend) tabLeyendas.setAttribute('aria-selected', String(isLeyendas));

    panelCapas.classList.toggle('active', isCapas);
    if (hasSearch) panelBusqueda.classList.toggle('active', isBusqueda);
    if (hasLegend) panelLeyendas.classList.toggle('active', isLeyendas);

    if (isLeyendas && needsLegendUpdate && hasLegend) {
      updateLegend({ services, layerIndex, panel });
      needsLegendUpdate = false;
    }
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  }

  const debouncedLegendUpdate = debounce(() => {
    if (hasLegend && panelLeyendas.classList.contains('active')) {
      updateLegend({ services, layerIndex, panel });
      needsLegendUpdate = false;
    } else {
      needsLegendUpdate = true;
    }
  }, 250);

  tabCapas.addEventListener('click', () => setTab('capas'));
  if (hasSearch) tabBusqueda.addEventListener('click', () => setTab('busqueda'));
  if (hasLegend) tabLeyendas.addEventListener('click', () => setTab('leyendas'));
  setTab('capas');

  const treeRoot = panel.querySelector('#pf-tree');
  const layerCheckboxes = new Map();


  function getLegendUrlIfVisible(node, layerIndex) {
    if (!node) return null;
    const id = node.id || node.layers || node.layer;
    const lyr = layerIndex.get(id);
    if (!lyr || !lyr.getVisible()) return null;

    if (node.legend === false) return null;
    if (typeof node.legend === 'string' && node.legend.trim()) return node.legend;
    if (node.type === 'wms') return buildLegendUrl(node);
    return null;
  }

  function buildWmsUrl(base, params) {
    try {
      const url = new URL(base, window.location.origin);
      if (url.searchParams.has('p1')) {
        const proxied = new URL(url.searchParams.get('p1'));
        for (const [key, value] of Object.entries(params)) proxied.searchParams.set(key, value);
        url.searchParams.set('p1', proxied.toString());
        return url.toString();
      }
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
      }
      return url.toString();
    } catch {
      const separator = base.includes('?') ? '&' : '?';
      const query = Object.entries(params)
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join('&');
      return `${base}${separator}${query}`;
    }
  }

  function buildLegendUrl(node) {
    return buildWmsUrl(node.baseUrlToPrint || node.url, {
      version: node.version || '1.3.0',
      service: 'WMS',
      request: 'GetLegendGraphic',
      sld_version: '1.1.0',
      LAYER: node.layers || node.layer || '',
      format: 'image/png',
      STYLE: 'default'
    });
  }

  async function updateLegend({ services, layerIndex, panel }) {
    const box = panel.querySelector('#pf-legend');
    if (!box) return;

    // Build hierarchical structure containing only visible layers or folders with visible layers
    function buildVisibleTree(nodes) {
      const result = [];
      for (const n of nodes) {
        if (!n) continue;
        if (n.type === 'folder' && Array.isArray(n.children)) {
          const children = buildVisibleTree(n.children);
          if (children.length > 0) {
            result.push({ isFolder: true, name: n.name || 'Carpeta', children });
          }
        } else {
          // Layer (WMS, WMTS, Vector...)
          const url = getLegendUrlIfVisible(n, layerIndex);
          if (url) {
            result.push({ isLayer: true, node: n, name: n.name || n.layers || n.layer, defaultUrl: url });
          }
        }
      }
      return result;
    }

    const tree = buildVisibleTree(services);

    if (tree.length === 0) {
      box.innerHTML = `<div class="pf-muted pf-small">No hay capas con leyenda visibles.</div>`;
      return;
    }

    box.innerHTML = '<div class="pf-legend-item"><div class="pf-legend-title flex items-center justify-center">Cargando leyendas...</div></div>';

    const fetchQueue = [];

    function renderTreeHTML(nodes, depth = 0) {
      let html = '';
      for (const item of nodes) {
        if (item.isFolder) {
          html += `
            <div class="pf-legend-folder" style="--indent: ${depth * 16}px;">
              <div class="pf-legend-folder-title" role="button" tabindex="0" aria-expanded="true" title="${item.name}">${item.name}</div>
              <div class="pf-legend-folder-content">
                ${renderTreeHTML(item.children, depth + 1)}
              </div>
            </div>`;
        } else if (item.isLayer) {
          const id = `legend-node-${Math.random().toString(36).substring(2, 9)}`;
          fetchQueue.push({ ...item, domId: id });
          html += `<div class="pf-legend-item pf-legend-node" id="${id}" style="--indent: ${depth * 16}px;"></div>`;
        }
      }
      return html;
    }

    const treeHtml = renderTreeHTML(tree);
    box.innerHTML = treeHtml;

    // Make legend folders collapsible
    box.querySelectorAll('.pf-legend-folder-title').forEach(folderTitle => {
      folderTitle.style.cursor = 'pointer';
      folderTitle.title = 'Haz clic para expandir o contraer';

      const toggleFolder = () => {
        const content = folderTitle.nextElementSibling;
        if (content && content.classList.contains('pf-legend-folder-content')) {
          const isVisible = content.style.display !== 'none';
          content.style.display = isVisible ? 'none' : 'block';
          folderTitle.setAttribute('aria-expanded', String(!isVisible));
        }
      };

      folderTitle.addEventListener('click', toggleFolder);
      folderTitle.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleFolder();
        }
      });
    });

    await Promise.allSettled(fetchQueue.map(async (layer) => {
      const container = box.querySelector(`#${layer.domId}`);
      if (!container) return;

      let contentHtml = `<img class="pf-legend-img" loading="lazy" src="${layer.defaultUrl}" alt="Leyenda ${layer.name}" />`;

      try {
        const r = await fetch(layer.defaultUrl, { mode: 'cors' });
        if (r.ok) {
          const type = (r.headers.get('content-type') || '').toLowerCase();

          if (type.includes('text/html') || type.includes('text/xml') || type.includes('application/vnd.ogc.se_xml')) {
            const text = await r.text();
            if (text && text.trim().length > 0) {
              if (!/ServiceExceptionReport|<ServiceException|<Exception/i.test(text)) {
                if (type.includes('text/html')) {
                  contentHtml = `<div class="pf-legend-html-content">${text}</div>`;
                }
              } else {
                // The server explicitly returned an XML exception instead of an image/html legend
                const fallbackUrl = buildLegendUrl(layer.node);
                if (fallbackUrl && fallbackUrl !== layer.defaultUrl) {
                  contentHtml = `<img class="pf-legend-img" loading="lazy" src="${fallbackUrl}" alt="Leyenda ${layer.name}" />`;
                } else {
                  contentHtml = `<div class="pf-muted pf-small">Leyenda no disponible</div>`;
                }
              }
            }
          }
        } else {
          // HTTP error code (e.g., 400 Bad Request or 500)
          const fallbackUrl = buildLegendUrl(layer.node);
          if (fallbackUrl && fallbackUrl !== layer.defaultUrl) {
            contentHtml = `<img class="pf-legend-img" loading="lazy" src="${fallbackUrl}" alt="Leyenda ${layer.name}" />`;
          }
        }
      } catch (e) {
        // Network or CORS error: browser will try the default img tag natively, 
        // we leave contentHtml as the defaultUrl img
      }

      container.innerHTML = `
        <div class="pf-legend-title" title="${layer.name}">${layer.name}</div>
        ${contentHtml}
      `;
      // Force legend icons inline — Tailwind preflight resets img to display:block
      // and wins over CSS rules due to @layer cascade. Inline styles are the only
      // reliable override.
      container.querySelectorAll('img').forEach(img => {
        img.style.display = 'inline-block';
        img.style.verticalAlign = 'middle';
        img.style.marginRight = '4px';
      });
    }));
  }


  /* ===== Árbol de capas ===== */

  function makeSliderRow(startVal, onInput, depth) {
    const srow = el('div', 'pf-slider');
    srow.style.setProperty('--indent', `${depth * 16}px`);
    const pct = el('span', 'pf-pct', `${startVal}%`);
    const r = el('input', 'pf-range');
    r.type = 'range'; r.min = '0'; r.max = '100'; r.value = String(startVal);
    r.addEventListener('input', () => { pct.textContent = `${r.value}%`; onInput(Number(r.value)); });
    srow.appendChild(pct);
    srow.appendChild(r);
    srow.style.display = 'none';
    return srow;
  }

  function addLayerNode(node, depth) {
    const id = node.id || node.layers;
    const layer = layerIndex.get(id);
    const li = el('li', 'pf-item');
    li.style.setProperty('--indent', `${depth * 16}px`);

    const row = el('div', 'pf-row');
    const left = el('div', 'pf-left');

    const gap = el('span', 'pf-gap'); left.appendChild(gap);
    const ic = el('span', 'pf-ico'); ic.innerHTML = iconFor(node); left.appendChild(ic);

    const lab = el('label', 'pf-chkwrap cursor-pointer flex items-center gap-2 min-w-0');
    const chk = el('input', 'pf-chk'); chk.type = 'checkbox'; chk.checked = !!(layer && layer.getVisible());
    layerCheckboxes.set(id, chk);
    chk.addEventListener('change', () => {
      const lyr = layerIndex.get(id);
      if (!lyr) return;
      lyr.setVisible(chk.checked);
      if (chk.checked) {
        if (node.isBase || lyr.get('isBase')) {
          lyr.set('isBase', true);
          lyr.setZIndex(-10000);
          if (node.exclusiveBase === true || lyr.get('exclusiveBase') === true) {
            layerIndex.forEach((otherLayer, otherId) => {
              const otherIsBase = otherLayer.get('isBase') || otherLayer.get('node')?.isBase;
              if (otherLayer === lyr || !otherIsBase) return;
              otherLayer.setVisible(false);
              const otherCheckbox = layerCheckboxes.get(otherId);
              if (otherCheckbox) otherCheckbox.checked = false;
            });
          }
        } else {
          let maxZ = 0;
          layerIndex.forEach(l => { if (!l.get('isBase')) maxZ = Math.max(maxZ, l.getZIndex() || 0); });
          lyr.setZIndex(maxZ + 1);
        }
      }
      debouncedLegendUpdate();
    });
    const txt = el('span', 'pf-label', node.name);
    txt.title = node.name;
    lab.appendChild(chk); lab.appendChild(txt);
    left.appendChild(lab);

    const right = el('div', 'pf-right');
    // botón opacidad
    const startVal = Math.round(((layer && layer.getOpacity()) ?? 1) * 100);
    const srow = makeSliderRow(startVal, (val) => {
      const lyr = layerIndex.get(id); if (lyr) lyr.setOpacity(val / 100);
    }, depth);
    li.appendChild(srow);

    // Históricamente el control se mostraba por defecto; `false` permite ocultarlo.
    if (node.opacityControl !== false) {
      const toggleBtn = el('button', 'pf-slider-btn');
      toggleBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-brand-600" viewBox="0 0 24 24" fill="currentColor">
          <path d="M21 12.79A9 9 0 1111.21 3a7 7 0 109.79 9.79z"/>
        </svg>`;
      toggleBtn.title = 'Ajustar opacidad';
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isHidden = srow.style.display === 'none';
        srow.style.display = isHidden ? 'flex' : 'none';
      });
      right.appendChild(toggleBtn);
    }

    row.appendChild(left);
    row.appendChild(right);
    li.appendChild(row);
    return li;
  }

  function addFolderNode(node, depth) {
    const li = el('li');
    const row = el('div', 'pf-row');
    row.style.setProperty('--indent', `${depth * 16}px`);

    const left = el('div', 'pf-left');
    const caret = el('button', 'pf-caret', '');
    caret.type = 'button';
    caret.innerHTML = Icon.caret(!!node.expanded);
    left.appendChild(caret);

    const ficon = el('span', 'pf-ico'); ficon.innerHTML = Icon.folder; left.appendChild(ficon);
    const label = el('span', 'pf-label pf-folder', node.name);
    label.title = node.name;
    left.appendChild(label);

    row.appendChild(left);
    row.appendChild(el('div', 'pf-right'));

    const children = el('ul', 'pf-tree');
    children.style.display = node.expanded ? 'block' : 'none';

    caret.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = children.style.display !== 'none';
      children.style.display = open ? 'none' : 'block';
      caret.innerHTML = Icon.caret(!open);
    });

    (node.children || []).forEach((ch) => {
      if (ch.type === 'folder') children.appendChild(addFolderNode(ch, depth + 1));
      else children.appendChild(addLayerNode(ch, depth + 1));
    });

    li.appendChild(row);
    li.appendChild(children);
    return li;
  }

  // Construir árbol
  services.forEach((n) => {
    if (n.type === 'folder') treeRoot.appendChild(addFolderNode(n, 0));
    else treeRoot.appendChild(addLayerNode(n, 0));
  });
  if (hasLegend) updateLegend({ services, layerIndex, panel });

  (function normalizeZ() {
    // baja las bases
    let hasVisibleExclusiveBase = false;
    layerIndex.forEach((l) => {
      const isBase = l.get('isBase') || (l.get('node') && l.get('node').isBase);
      if (isBase) {
        l.set('isBase', true);
        l.setZIndex(-10000);
        const exclusiveBase = l.get('exclusiveBase') === true || l.get('node')?.exclusiveBase === true;
        if (exclusiveBase && l.getVisible()) {
          if (hasVisibleExclusiveBase) {
            l.setVisible(false);
            const checkbox = layerCheckboxes.get(l.get('node')?.id);
            if (checkbox) checkbox.checked = false;
          } else {
            hasVisibleExclusiveBase = true;
          }
        }
      }
    });

    // apila las no base por encima: primera en el índice = mayor z (= encima en el mapa)
    let nonBaseCount = 0;
    layerIndex.forEach((l) => {
      if (!l.get('isBase') && l.getVisible()) nonBaseCount++;
    });
    let z = nonBaseCount;
    layerIndex.forEach((l) => {
      if (!l.get('isBase') && l.getVisible()) {
        l.setZIndex(z--);
      }
    });
  })();

  if (hasSearch) {
    setupSearch({
      map,
      container: panelBusqueda,
      searchExtent,
      searchCrs,
      onPick: ({ coordView }) => {
        if (!coordView || !Number.isFinite(coordView[0]) || !Number.isFinite(coordView[1])) return;
        map.getView().animate({ center: coordView, zoom: 15, duration: 300 });
      }
    });
  }

  const handleInfoEvent = async (evt) => {
    if (!infoEnabled) return;
    const coordinate = evt.coordinate;

    if (!mouseOver) _clickFeature.setGeometry(new Point(coordinate));

    // 1) WMS visibles (en orden de Z) - Parallelize fetches
    const layersOrdered = getVisibleLayersInZOrder(layerIndex);
    const wmsPromises = layersOrdered.map(async (layer) => {
      const node = layer.get('node') || {};
      // Skip layers explicitly marked as non-queryable
      if (node.info === false) return null;
      const title = node.name || node.layers || layer.get('id');
      const infoUrl = buildWmsInfoUrl({ layer, map, coordinate, infoFormat: 'text/html' });
      if (infoUrl) {
        const html = await fetchText(infoUrl);
        if (html) {
          const cleanHtml = node.popup?.mode === 'clean-html';
          return { id: `wms-${layer.get('id')}`, title, html: cleanServiceHTML(html, node.popup), compact: cleanHtml };
        }
      }
      return null;
    });

    // 2) Vectoriales bajo el cursor (agrupar por capa)
    const vectorHits = new Map();
    map.forEachFeatureAtPixel(
      evt.pixel,
      (feature, hitLayer) => {
        if (!hitLayer || !hitLayer.getVisible()) return;
        const lid = hitLayer.get('id') || 'vector';
        if (!vectorHits.has(lid)) vectorHits.set(lid, []);
        vectorHits.get(lid).push(feature);
      },
      { hitTolerance: 5 }
    );

    const results = await Promise.all(wmsPromises);
    const panels = results.filter(Boolean);

    vectorHits.forEach((feats, lid) => {
      const hitLayer = layerIndex.get(lid);
      const node = hitLayer?.get('node') || {};
      const title = node.name || lid;
      const html = htmlFromAttributes(title, feats);
      panels.push({ id: `vec-${lid}`, title, html });
    });

    if (panels.length === 0 && mouseOver) {
      if (map.__gfiOverlay) map.__gfiOverlay.setPosition(undefined);
      _clickFeature.setGeometry(null);
    } else {
      if (mouseOver) _clickFeature.setGeometry(new Point(coordinate));
      showMultiTabPopup(map, coordinate, panels, _clickFeature);
    }
  };

  let debounceTimeout = null;
  if (mouseOver) {
    map.on('pointermove', (evt) => {
      if (evt.dragging) {
        if (map.__gfiOverlay) map.__gfiOverlay.setPosition(undefined);
        _clickFeature.setGeometry(null);
        return;
      }
      clearTimeout(debounceTimeout);
      debounceTimeout = setTimeout(() => handleInfoEvent(evt), 400);
    });
  } else {
    map.on('singleclick', handleInfoEvent);
  }

  return {
    setInfoEnabled(value) {
      infoEnabled = Boolean(value);
      if (!infoEnabled) {
        if (map.__gfiOverlay) map.__gfiOverlay.setPosition(undefined);
        _clickFeature.setGeometry(null);
      }
    },
  };
}
