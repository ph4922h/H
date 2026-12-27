import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { RefreshCw } from 'lucide-react';
import 'leaflet/dist/leaflet.css';

interface LiveLeafletMapProps {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  label: string;
  className?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * Mapa real gratuito usando Leaflet + OpenStreetMap (sem chave de API e sem cartão).
 * Só é renderizado quando há coordenadas reais autorizadas pelo dispositivo E.
 */
export function LiveLeafletMap({
  lat,
  lng,
  accuracyMeters,
  label,
  className = 'w-full h-[360px] sm:h-[440px]',
  onRefresh,
  refreshing = false,
}: LiveLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const lastCenteredRef = useRef<{ lat: number; lng: number } | null>(null);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (!mapRef.current) {
      const map = L.map(el, {
        zoomControl: false,
        attributionControl: false,
        touchZoom: true,
        dragging: true,
        doubleClickZoom: true,
        scrollWheelZoom: true,
      }).setView([lat, lng], 16);

      L.control
        .attribution({
          prefix: false,
          position: 'bottomright',
        })
        .addTo(map);

      const layer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
        className: 'he-dark-osm-tiles',
      });

      layer.on('tileerror', () => setTileError(true));
      layer.on('tileload', () => setTileError(false));
      layer.addTo(map);

      mapRef.current = map;
      lastCenteredRef.current = { lat, lng };
      window.setTimeout(() => {
        map.invalidateSize();
      }, 120);
    }

    const map = mapRef.current;
    const prev = lastCenteredRef.current;
    if (!prev || prev.lat !== lat || prev.lng !== lng) {
      map.setView([lat, lng], Math.max(map.getZoom(), 15), { animate: true });
      lastCenteredRef.current = { lat, lng };
    }

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    } else {
      markerRef.current = L.circleMarker([lat, lng], {
        radius: 8,
        fillColor: '#5C94FF',
        color: '#F2F4F8',
        weight: 2.5,
        opacity: 1,
        fillOpacity: 0.95,
      })
        .bindPopup(label)
        .addTo(map);
    }

    const radius = typeof accuracyMeters === 'number' && accuracyMeters > 0 ? accuracyMeters : 0;
    if (radius > 0) {
      if (accuracyCircleRef.current) {
        accuracyCircleRef.current.setLatLng([lat, lng]).setRadius(radius);
      } else {
        accuracyCircleRef.current = L.circle([lat, lng], {
          radius,
          color: '#5C94FF',
          weight: 1,
          fillColor: '#5C94FF',
          fillOpacity: 0.14,
        }).addTo(map);
      }
    } else if (accuracyCircleRef.current) {
      accuracyCircleRef.current.remove();
      accuracyCircleRef.current = null;
    }
  }, [lat, lng, accuracyMeters, label]);

  useEffect(() => {
    const el = containerRef.current;
    const map = mapRef.current;
    if (!el || !map || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        accuracyCircleRef.current = null;
        lastCenteredRef.current = null;
      }
    };
  }, []);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div
        ref={containerRef}
        className="w-full h-full z-0"
        aria-label={`Mapa mostrando a localização compartilhada de ${label}`}
      />
      {onRefresh ? (
        <button
          type="button"
          onClick={() => {
            if (mapRef.current && typeof lat === 'number' && typeof lng === 'number') {
              mapRef.current.flyTo([lat, lng], Math.max(mapRef.current.getZoom(), 16), {
                duration: 0.6,
              });
            }
            onRefresh();
          }}
          disabled={refreshing}
          aria-busy={refreshing}
          aria-label="Atualizar e centralizar localização"
          title="Atualizar e centralizar"
          className="absolute bottom-3 left-3 z-[400] min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-70"
        >
          <RefreshCw
            className={`w-5 h-5 text-[var(--color-accent)] ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      ) : null}
      {tileError ? (
        <div
          role="status"
          className="pointer-events-none absolute bottom-16 left-3 right-3 z-[400] rounded-xl bg-[#11141B]/90 border border-white/[0.1] px-3 py-2 text-[11px] text-[#C5CDDC] text-center"
        >
          Mapa em grade sem blocos OpenStreetMap no momento. Coordenadas reais preservadas abaixo.
        </div>
      ) : null}
    </div>
  );
}
