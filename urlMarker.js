import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import { fromLonLat } from 'ol/proj.js';
import { Icon, Style } from 'ol/style.js';

export function createUrlMarkerLayer(marker, viewProjection) {
  const feature = new Feature({
    geometry: new Point(fromLonLat([marker.lng, marker.lat], viewProjection)),
    markerOrigin: 'url-parameters',
  });
  const source = new VectorSource({ features: [feature] });
  const layer = new VectorLayer({
    source,
    style: new Style({
      image: new Icon({
        src: marker.iconUrl,
        anchor: [0.5, 1],
        scale: 0.72,
      }),
    }),
  });
  layer.set('id', 'URL_MARKER');
  layer.set('name', 'Ubicación');
  layer.setZIndex(20000);
  return layer;
}
