import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface LiveLeafletMapProps {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  label: string;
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
}: LiveLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (!mapRef.current) {
      const map = L.map(el, {
        zoomControl: true,
        attributionControl: true,
      }).setView([lat, lng], 16);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
        className: 'he-dark-osm-tiles',
      }).addTo(map);

      mapRef.current = map;
    }

    const map = mapRef.current;
    map.setView([lat, lng], Math.max(map.getZoom(), 15), { animate: true });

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
    }
  }, [lat, lng, accuracyMeters, label]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        accuracyCircleRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="w-full h-[360px] sm:h-[440px] z-0"
      aria-label={`Mapa mostrando a localização compartilhada de ${label}`}
    />
  );
}
