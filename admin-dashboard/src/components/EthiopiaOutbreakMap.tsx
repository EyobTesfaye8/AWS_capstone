import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { RegionRiskSummary } from '../api/backendApi';

// Approximate centroids for Ethiopian regions + demo regions (no API key needed via OpenStreetMap!)
const REGION_COORDS: Record<string, [number, number]> = {
  'addis ababa': [9.0192, 38.7525],
  oromia: [7.546, 40.6347],
  amhara: [11.3494, 37.9785],
  snnpr: [6.5157, 36.9541],
  sidama: [6.7376, 38.4682],
  tigray: [13.4967, 39.4753],
  somali: [6.6612, 43.7908],
  afar: [11.7559, 40.9587],
  harari: [9.3139, 42.1182],
  'dire dawa': [9.6009, 41.8501],
  gambela: [7.922, 34.1532],
  'benishangul-gumuz': [10.7803, 35.5658],
  'south west ethiopia': [7.0, 35.9],
  'central ethiopia': [7.7, 37.9],
  adama: [8.54, 39.27],
  hawassa: [7.0504, 38.4955],
  'bahir dar': [11.5742, 37.3614],
  jimma: [7.6734, 36.8344],
  mekelle: [13.4967, 39.4753],
  bishoftu: [8.7523, 38.9785],
  shashemene: [7.2, 38.6],
  wolaita: [6.8431, 37.7615],
  arba: [6.0333, 37.55],
  gondar: [12.6, 37.4667],
};

function resolveCoords(region: string, idx: number): [number, number] {
  const norm = region.trim().toLowerCase();
  if (REGION_COORDS[norm]) return REGION_COORDS[norm];
  for (const [k, coords] of Object.entries(REGION_COORDS)) {
    if (norm.includes(k) || k.includes(norm)) return coords;
  }
  // Deterministic offset near central Ethiopia if custom region name is used
  const angle = (idx * 2.1) % (Math.PI * 2);
  return [9.0 + Math.sin(angle) * 1.4, 38.8 + Math.cos(angle) * 1.8];
}

function riskColor(level: RegionRiskSummary['risk_level']): string {
  if (level === 'high') return '#DC2626';
  if (level === 'moderate') return '#D97706';
  return '#15803D';
}

export function EthiopiaOutbreakMap({ regions }: { regions: RegionRiskSummary[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [9.0, 39.2],
      zoom: 6,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 16,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!layerRef.current) return;
    layerRef.current.clearLayers();

    const displayRegions: RegionRiskSummary[] =
      regions.length > 0
        ? regions
        : [
            {
              region: 'Oromia',
              total_scans: 0,
              diseased_scans: 0,
              escalated_scans: 0,
              affected_farm_count: 0,
              dominant_condition: 'No live scans yet',
              avg_humidity_pct: null,
              risk_level: 'low',
            },
          ];

    displayRegions.forEach((r, idx) => {
      const [lat, lon] = resolveCoords(r.region, idx);
      const color = riskColor(r.risk_level);
      const radius = Math.min(34, Math.max(10, 10 + r.total_scans * 2.5));
      const circle = L.circleMarker([lat, lon], {
        radius,
        color,
        fillColor: color,
        fillOpacity: regions.length > 0 ? 0.55 : 0.25,
        weight: 2,
      });
      circle.bindPopup(
        `<div style="font-size:12px;line-height:1.45">
          <strong>${r.region}</strong><br/>
          Risk: <span style="color:${color};font-weight:700;text-transform:uppercase">${r.risk_level}</span><br/>
          Scans: ${r.total_scans} (Diseased: ${r.diseased_scans}, Escalated: ${r.escalated_scans})<br/>
          Dominant: ${r.dominant_condition ?? '—'}<br/>
          Avg Humidity: ${r.avg_humidity_pct != null ? `${r.avg_humidity_pct}%` : '—'}
        </div>`,
      );
      circle.addTo(layerRef.current!);
    });
  }, [regions]);

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className="h-80 w-full overflow-hidden rounded-xl border border-slate-200 z-0"
      />
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-700" /> Low risk
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Moderate risk
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> High risk hotspot
        </span>
        <span className="text-slate-400">Powered by OpenStreetMap + Leaflet (no API key)</span>
      </div>
    </div>
  );
}
