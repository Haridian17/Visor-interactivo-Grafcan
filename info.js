import Overlay from 'ol/Overlay.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { Vector as VectorLayer } from 'ol/layer.js';
import { Vector as VectorSource } from 'ol/source.js';
import { Circle as CircleStyle, Fill, Stroke, Style, Icon } from 'ol/style.js';

/* Minimal sanitize: remove only tags that can break the page */
function sanitizePopupHTML(raw) {
  let html = String(raw ?? '');
  html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  html = html.replace(/<meta[^>]*>/gi, '');
  html = html.replace(/<title[\s\S]*?<\/title>/gi, '');
  return html;
}

function getServiceHTMLSections(sandbox) {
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

  return { header, footer, tableLooksRule };
}

function buildWMSInfoUrl(layer, coordinate, map) {
  const src = layer && layer.getSource && layer.getSource();
  if (!src || !src.getFeatureInfoUrl) return null;
  const node = layer.get('node') || {};
  const view = map.getView();
  return src.getFeatureInfoUrl(
    coordinate,
    view.getResolution(),
    view.getProjection(),
    {
      INFO_FORMAT: 'text/html',
      QUERY_LAYERS: src.getParams ? src.getParams().LAYERS : undefined,
      FEATURE_COUNT: node.featureCount ?? 1,
    }
  );
}

/** Return a DocumentFragment with:
 *  - header tables kept as-is (logo/blue bar/etc)
 *  - a rebuilt aligned table with all TRs that have >= 2 TDs, in order
 *  - optional footer rule tables preserved
 */
function rebuildContentFromServiceHTML(rawHtml, popup = {}) {
  const sandbox = document.createElement('div');
  sandbox.innerHTML = sanitizePopupHTML(rawHtml || '');

  if (popup.mode === 'clean-html') {
    if (popup.removeHeader) sandbox.querySelectorAll('header').forEach((n) => n.remove());
    if (popup.removeFooter) sandbox.querySelectorAll('footer').forEach((n) => n.remove());

    const { header, footer, tableLooksRule } = getServiceHTMLSections(sandbox);
    if (popup.removeHeader) header.forEach((n) => n.remove());
    if (popup.removeFooter) footer.filter(tableLooksRule).forEach((n) => n.remove());

    const frag = document.createDocumentFragment();
    Array.from(sandbox.childNodes).forEach((n) => frag.appendChild(n.cloneNode(true)));
    return frag;
  }

  const frag = document.createDocumentFragment();

  // Pick up tables AND relevant paragraphs for alternative legends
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
        // A paragraph indicates we are in the data section (e.g. alternative legend)
        inData = true;
        dataNodes.push(n);
      } else {
        header.push(n);
      }
    } else {
      if (n.tagName === 'P' || (n.tagName === 'TABLE' && tableHasDataRows(n))) {
        dataNodes.push(n);
      } else if (n.tagName === 'TABLE') {
        // Could be an alternative legend table or a footer rule
        if (n.querySelector('td.valor') || n.querySelector('img')) {
          dataNodes.push(n);
        } else {
          footer.push(n);
        }
      }
    }
  });

  // 1) Append header tables as-is, unless configured otherwise
  if (!(popup.mode === 'clean-html' && popup.removeHeader)) {
    header.forEach((t) => frag.appendChild(t.cloneNode(true)));
  }

  // 2) Build neat, aligned tables from dataRows OR pass through paragraphs and special legend tables
  dataNodes.forEach((n) => {
    if (n.tagName === 'P') {
      frag.appendChild(n.cloneNode(true));
    } else if (n.tagName === 'TABLE') {
      // Check if it's an alternative legend table (usually 1 row, 1 cell with class="valor" or an img)
      const isAltLegendTable = !tableHasDataRows(n) && (n.querySelector('td.valor') || n.querySelector('img'));

      if (isAltLegendTable) {
        frag.appendChild(n.cloneNode(true));
      } else {
        // Standard feature info table data
        // Create a separate clean table for each source table to preserve sibling relationships and display styles
        const cleanTable = document.createElement('table');
        cleanTable.className = 'gfi-clean';

        // Preserve original styles (like display: none for collapsible elements)
        if (n.hasAttribute('style')) {
          cleanTable.setAttribute('style', n.getAttribute('style'));
        }

        const cleanTbody = document.createElement('tbody');
        cleanTable.appendChild(cleanTbody);

        Array.from(n.querySelectorAll('tr')).forEach((tr) => {
          const cells = Array.from(tr.querySelectorAll('td'));
          if (cells.length >= 2) {
            const trOut = document.createElement('tr');
            const th = document.createElement('th');
            th.textContent = (cells[0].textContent || '').replace(/\s+/g, ' ').trim().replace(/:\s*$/, '') + ':';
            const td = document.createElement('td');
            td.innerHTML = cells.slice(1).map((c) => c.innerHTML).join(' ');
            trOut.appendChild(th);
            trOut.appendChild(td);
            cleanTbody.appendChild(trOut);
          }
        });

        if (cleanTbody.children.length > 0) {
          frag.appendChild(cleanTable);
        }
      }
    }
  });

  // 3) Append footer rule-like tables, unless configured otherwise
  if (!(popup.mode === 'clean-html' && popup.removeFooter)) {
    footer
      .filter(tableLooksRule)
      .forEach((t) => frag.appendChild(t.cloneNode(true)));
  }

  return frag;
}

export function setupInfo({ map, layerIndex, mouseOver = false }) {
  // Popup DOM Wrapper (lets OL position freely without fighting tailwind transforms)
  const wrapper = document.createElement('div');
  wrapper.id = 'popup-wrapper';
  wrapper.style.position = 'absolute';

  const container = document.createElement('div');
  container.id = 'popup';

  const close = document.createElement('button');
  close.id = 'popup-closer';
  close.textContent = '×';

  const content = document.createElement('div');
  content.id = 'popup-content';

  container.appendChild(close);
  container.appendChild(content);
  wrapper.appendChild(container);

  // Overlay
  const overlay = new Overlay({
    element: wrapper,
    autoPan: { animation: { duration: 200 } },
    autoPanMargin: 24,
    positioning: 'bottom-center',
    offset: [0, -40]
  });
  map.addOverlay(overlay);

  // Native Vector Layer Marker (Canvas-rendered)
  const markerFeature = new Feature();
  const markerSource = new VectorSource({ features: [markerFeature] });
  const markerLayer = new VectorLayer({
    source: markerSource,
    zIndex: 10005, // Render above map layers
    style: new Style({
      image: new CircleStyle({
        radius: 8,
        fill: new Fill({ color: '#dc2626' }),
        stroke: new Stroke({ color: 'white', width: 2 })
      })
    })
  });
  map.addLayer(markerLayer);

  const hideInfo = () => {
    overlay.setPosition(undefined);
    markerFeature.setGeometry(null);
  };

  close.addEventListener('click', hideInfo);

  // State
  let infoEnabled = false;
  let activeLayerId = null;

  function setInfoEnabled(on) {
    infoEnabled = !!on;
    if (!on) hideInfo();
  }
  function setInfoLayerKey(id) {
    activeLayerId = id;
  }

  let debounceTimeout = null;

  const handleInfoEvent = (coordinate) => {
    const layer = layerIndex.get(activeLayerId);
    if (!layer || !layer.getVisible()) return;
    const node = layer.get('node') || {};

    const url = buildWMSInfoUrl(layer, coordinate, map);
    if (!url) return;

    if (!mouseOver) {
      content.innerHTML = '<div class="text-slate-500 text-sm p-2">Cargando…</div>';
      overlay.setPosition(coordinate);
      markerFeature.setGeometry(new Point(coordinate));
    }

    fetch(url, { mode: 'cors' })
      .then((r) => r.text())
      .then((html) => {
        const frag = rebuildContentFromServiceHTML(html, node.popup);

        const hasChildren = frag && frag.childNodes && frag.childNodes.length > 0;
        if (!hasChildren) {
          if (mouseOver) {
            hideInfo();
          } else {
            content.innerHTML = `
              <div class="gfi-empty">
                No hay información disponible para este punto.
              </div>`;
            overlay.setPosition(coordinate);
            markerFeature.setGeometry(new Point(coordinate));
          }
        } else {
          content.innerHTML = '';
          content.appendChild(frag);
          overlay.setPosition(coordinate);
          markerFeature.setGeometry(new Point(coordinate));
        }
      })
      .catch(() => {
        if (!mouseOver) {
          content.innerHTML = '<em>Error al consultar información</em>';
          overlay.setPosition(coordinate);
          markerFeature.setGeometry(new Point(coordinate));
        }
      });
  };

  if (mouseOver) {
    map.on('pointermove', (evt) => {
      if (evt.dragging) {
        hideInfo();
        return;
      }
      if (!infoEnabled || !activeLayerId) return;

      clearTimeout(debounceTimeout);
      debounceTimeout = setTimeout(() => {
        handleInfoEvent(evt.coordinate);
      }, 400); // 400ms debounce
    });
  } else {
    // Handle map clicks
    map.on('singleclick', (evt) => {
      if (!infoEnabled || !activeLayerId) return;
      handleInfoEvent(evt.coordinate);
    });
  }

  // Event delegation to handle collapsible elements from WMS HTML like onclick="show(this)"
  content.addEventListener('click', (e) => {
    // Check if clicked element was meant to toggle a sibling
    const target = e.target;
    // The original HTML uses onclick="show(this)" mostly on elements with class "enlace"
    if (target && target.classList && target.classList.contains('enlace')) {
      let next = target.nextElementSibling;
      // Find the next element node
      while (next && next.nodeType !== 1) {
        next = next.nextSibling;
      }
      if (next) {
        if (next.style.display === 'none' || getComputedStyle(next).display === 'none') {
          next.style.display = 'block';
        } else {
          next.style.display = 'none';
        }
      }
    }
  });

  return { setInfoEnabled, setInfoLayerKey, overlay };
}


