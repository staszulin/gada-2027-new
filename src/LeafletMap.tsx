// Real map (OpenStreetMap tiles). Loaded on demand, so the app opens without the map library.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export type LeafletPoint = { id: string; label: string; city: string; color: string; num?: number; ll: [number, number] };

const HOME: [number, number] = [32.992, 35.691];

// branch names come from people's phones through sync: never put them into the page as HTML
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export default function LeafletMap({
  points,
  showLine,
  onFail,
}: {
  points: LeafletPoint[];
  showLine: boolean;
  onFail: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const loadedRef = useRef<boolean>(false);
  const errorsRef = useRef<number>(0);
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const map = L.map(hostRef.current, { zoomControl: true, attributionControl: true }).setView([32.5, 35.2], 8);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    });
    tiles.on('tileload', () => {
      loadedRef.current = true;
    });
    tiles.on('tileerror', () => {
      errorsRef.current += 1;
      if (!loadedRef.current && errorsRef.current >= 3) onFailRef.current();
    });
    tiles.addTo(map);
    const sat = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, attribution: 'Imagery © Esri' }
    );
    L.control.layers({ 'מפה': tiles, 'לוויין': sat }, undefined, { position: 'topleft' }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      // stop any pan/zoom still running, so no Leaflet timer fires on a removed map
      map.stop();
      map.off();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // redraw only when the stops themselves change, so the map keeps the driver's zoom
  // when the clock ticks or something unrelated on the screen changes
  const sig = JSON.stringify(points);
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const latlngs: [number, number][] = [HOME];
    L.marker(HOME, {
      icon: L.divIcon({ className: 'lf-pin-wrap', html: '<div class="lf-pin lf-home">🏠</div>', iconSize: [34, 34] }),
    })
      .bindTooltip('קצרין (בסיס)')
      .addTo(layer);
    points.forEach((pt) => {
      latlngs.push(pt.ll);
      const label = pt.num ? String(pt.num) : '';
      const cls = pt.num ? 'lf-pin' : 'lf-pin lf-small';
      const size = pt.num ? 30 : 14;
      L.marker(pt.ll, {
        icon: L.divIcon({
          className: 'lf-pin-wrap',
          html: `<div class="${cls}" style="background:${esc(pt.color)}">${label}</div>`,
          iconSize: [size, size],
        }),
      })
        .bindTooltip(esc(`${pt.num ? pt.num + '. ' : ''}${pt.label} (${pt.city})`))
        .addTo(layer);
    });
    if (showLine && latlngs.length > 1) {
      L.polyline([...latlngs, HOME], { color: '#d4af37', weight: 4, opacity: 0.9 }).addTo(layer);
    }
    // no animation: an animated zoom left running when the screen changes throws inside Leaflet
    map.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30], maxZoom: 12, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, showLine]);

  return <div ref={hostRef} className="leaflet-host" />;
}
