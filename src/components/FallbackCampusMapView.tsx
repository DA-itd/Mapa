import {useCallback, useEffect, useRef, useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {Compass, ExternalLink, Layers, MapPin, Navigation, Plus, X} from 'lucide-react';
import type {
  ComputedRouteResult,
  ResolvedCampusLocation,
  RouteStepInfo,
  TravelModeOption,
} from '../types/campus';
import type {MapPickMode} from './CampusMapView';

interface FallbackCampusMapViewProps {
  locations: ResolvedCampusLocation[];
  selectedLocationId: string | null;
  onSelectLocation: (loc: ResolvedCampusLocation) => void;
  mapPickMode: MapPickMode;
  onMapPick: (coords: {lat: number; lng: number}) => void;
  onCancelMapPick: () => void;
  routeOrigin: {lat: number; lng: number} | null;
  routeDestination: {lat: number; lng: number} | null;
  travelMode: TravelModeOption;
  activeStepIndex: number;
  activeStepLocation: {lat: number; lng: number} | null;
  onRouteComputed: (route: ComputedRouteResult | null) => void;
  onRouteLoading: (loading: boolean) => void;
  onRouteError: (error: string | null) => void;
  onStartRouteTo: (loc: ResolvedCampusLocation) => void;
  onQuickPinNewPlace?: () => void;
  focusTarget: {lat: number; lng: number; zoom?: number; ts: number} | null;
}

const ITD_CAMPUS_CENTER: [number, number] = [24.0322, -104.6472];
const ITD_DEFAULT_ZOOM = 16;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function haversineMeters(
  a: {lat: number; lng: number},
  b: {lat: number; lng: number}
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatDuration(millis: number): string {
  const mins = Math.max(1, Math.round(millis / 60000));
  if (mins < 60) {
    return `${mins} min`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs} h ${rem} min`;
}

function createPinIcon(loc: ResolvedCampusLocation, isSelected: boolean): L.DivIcon {
  const isCommunity = loc.source === 'community-pin';
  const hasSpaces = loc.spaces.length > 0;
  const bg = isSelected
    ? '#6F1D3A'
    : isCommunity
      ? '#0f766e'
      : hasSpaces
        ? '#ffffff'
        : '#f8fafc';
  const border = isSelected
    ? '#4a1025'
    : isCommunity
      ? '#115e59'
      : '#cbd5e1';
  const textColor = isSelected || isCommunity ? '#ffffff' : '#0f172a';
  const codeColor =
    isSelected || isCommunity ? 'rgba(255,255,255,0.9)' : '#6F1D3A';
  const scale = isSelected ? 'transform:scale(1.08);' : '';

  const safeCode = escapeHtml(loc.code);
  const safeName = escapeHtml(loc.name);

  return L.divIcon({
    className: 'itd-leaflet-pin',
    iconSize: undefined,
    iconAnchor: [48, 32],
    html: `<div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;${scale}">
      <div style="display:flex;align-items:center;gap:6px;border-radius:8px;border:1px solid ${border};background:${bg};color:${textColor};padding:4px 8px;font-size:12px;font-weight:600;box-shadow:0 1px 4px rgba(15,23,42,0.18);white-space:nowrap;">
        <span style="font-family:var(--font-mono),monospace;font-size:11px;font-weight:700;color:${codeColor};">${safeCode}</span>
        <span style="max-width:130px;overflow:hidden;text-overflow:ellipsis;">${safeName}</span>
      </div>
      <div style="width:8px;height:8px;transform:translateY(-4px) rotate(45deg);border-right:1px solid ${border};border-bottom:1px solid ${border};background:${bg};"></div>
    </div>`,
  });
}

function createBadgeIcon(label: string, bgColor: string): L.DivIcon {
  const safeLabel = escapeHtml(label);
  return L.divIcon({
    className: 'itd-leaflet-badge',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="display:flex;height:28px;width:28px;align-items:center;justify-content:center;border-radius:9999px;border:2px solid #ffffff;background:${bgColor};color:#ffffff;font-size:12px;font-weight:700;box-shadow:0 2px 6px rgba(15,23,42,0.28);">${safeLabel}</div>`,
  });
}

function translateOsrmStep(
  type: string | undefined,
  modifier: string | undefined,
  name: string | undefined,
  idx: number
): {instruction: string; maneuver: string} {
  const street = name ? ` por ${name}` : '';
  const mod = (modifier ?? '').toLowerCase();
  const dirLabel = mod.includes('left')
    ? 'a la izquierda'
    : mod.includes('right')
      ? 'a la derecha'
      : mod.includes('straight')
        ? 'recto'
        : '';

  const maneuver = mod.includes('left')
    ? 'TURN_LEFT'
    : mod.includes('right')
      ? 'TURN_RIGHT'
      : type === 'arrive'
        ? 'DESTINATION'
        : 'STRAIGHT';

  if (type === 'depart') {
    return {
      instruction: `Sal${street || ' hacia el punto indicado'}`,
      maneuver: 'STRAIGHT',
    };
  }
  if (type === 'arrive') {
    return {
      instruction: `Llega a tu destino${street}`,
      maneuver: 'DESTINATION',
    };
  }
  if (type === 'turn' || type === 'end of road' || type === 'fork') {
    return {
      instruction: `Gira ${dirLabel || 'en el cruce'}${street}`.trim(),
      maneuver,
    };
  }
  return {
    instruction: `Continúa ${dirLabel}${street || ` (tramo ${idx + 1})`}`.trim(),
    maneuver,
  };
}

export function FallbackCampusMapView({
  locations,
  selectedLocationId,
  onSelectLocation,
  mapPickMode,
  onMapPick,
  onCancelMapPick,
  routeOrigin,
  routeDestination,
  travelMode,
  activeStepIndex,
  activeStepLocation,
  onRouteComputed,
  onRouteLoading,
  onRouteError,
  onStartRouteTo,
  onQuickPinNewPlace,
  focusTarget,
}: FallbackCampusMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const stepLayerRef = useRef<L.LayerGroup | null>(null);
  const fittedInitialRef = useRef(false);

  const [mapTypeId, setMapTypeId] = useState<'roadmap' | 'hybrid'>('roadmap');
  const [infoLoc, setInfoLoc] = useState<ResolvedCampusLocation | null>(null);

  const mapPickModeRef = useRef(mapPickMode);
  mapPickModeRef.current = mapPickMode;
  const onMapPickRef = useRef(onMapPick);
  onMapPickRef.current = onMapPick;
  const onSelectLocationRef = useRef(onSelectLocation);
  onSelectLocationRef.current = onSelectLocation;

  // Initialize Leaflet map
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: ITD_CAMPUS_CENTER,
      zoom: ITD_DEFAULT_ZOOM,
      zoomControl: true,
    });

    const markersLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const stepLayer = L.layerGroup().addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (mapPickModeRef.current === 'none') return;
      onMapPickRef.current({lat: ev.latlng.lat, lng: ev.latlng.lng});
    });

    mapRef.current = map;
    markersLayerRef.current = markersLayer;
    routeLayerRef.current = routeLayer;
    stepLayerRef.current = stepLayer;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      routeLayerRef.current = null;
      stepLayerRef.current = null;
    };
  }, []);

  // Switch tile layer between street (OSM) and satellite (Esri World Imagery)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.removeFrom(map);
    }

    const url =
      mapTypeId === 'hybrid'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    const attribution =
      mapTypeId === 'hybrid'
        ? 'Tiles &copy; Esri'
        : '&copy; OpenStreetMap contributors';

    const layer = L.tileLayer(url, {
      maxZoom: 20,
      attribution,
    }).addTo(map);

    tileLayerRef.current = layer;
  }, [mapTypeId]);

  // Render campus building markers
  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();
    const pinnedCoords: [number, number][] = [];

    for (const loc of locations) {
      if (!loc.location) continue;
      pinnedCoords.push([loc.location.lat, loc.location.lng]);
      const isSelected = selectedLocationId === loc.id;
      const marker = L.marker([loc.location.lat, loc.location.lng], {
        icon: createPinIcon(loc, isSelected),
        zIndexOffset: isSelected ? 1000 : loc.spaces.length > 0 ? 400 : 100,
        title: loc.name,
      });

      marker.on('click', () => {
        if (mapPickModeRef.current !== 'none') {
          onMapPickRef.current({
            lat: loc.location!.lat,
            lng: loc.location!.lng,
          });
          return;
        }
        setInfoLoc(loc);
        onSelectLocationRef.current(loc);
      });

      marker.addTo(markersLayer);
    }

    if (!fittedInitialRef.current && pinnedCoords.length > 0) {
      fittedInitialRef.current = true;
      if (pinnedCoords.length === 1) {
        map.setView(pinnedCoords[0], 17);
      } else {
        map.fitBounds(L.latLngBounds(pinnedCoords), {
          padding: [48, 48],
          maxZoom: 18,
        });
      }
    }
  }, [locations, selectedLocationId]);

  // Sync infoLoc if selectedLocationId changes externally
  useEffect(() => {
    if (!selectedLocationId) {
      setInfoLoc(null);
      return;
    }
    const found = locations.find((l) => l.id === selectedLocationId) ?? null;
    if (found?.location) {
      setInfoLoc(found);
    }
  }, [selectedLocationId, locations]);

  // Focus target panning
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.setView([focusTarget.lat, focusTarget.lng], focusTarget.zoom ?? 18, {
      animate: true,
    });
  }, [focusTarget]);

  // Routing layer (OSRM with direct campus-path fallback)
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    if (!map || !routeLayer) return;

    routeLayer.clearLayers();

    if (routeOrigin) {
      L.marker([routeOrigin.lat, routeOrigin.lng], {
        icon: createBadgeIcon('A', '#047857'),
        zIndexOffset: 1200,
      }).addTo(routeLayer);
    }

    if (routeDestination) {
      L.marker([routeDestination.lat, routeDestination.lng], {
        icon: createBadgeIcon('B', '#6F1D3A'),
        zIndexOffset: 1200,
      }).addTo(routeLayer);
    }

    if (!routeOrigin || !routeDestination) {
      onRouteComputed(null);
      onRouteError(null);
      return;
    }

    let cancelled = false;
    onRouteLoading(true);
    onRouteError(null);

    const profile =
      travelMode === 'DRIVING'
        ? 'driving'
        : travelMode === 'BICYCLING'
          ? 'bike'
          : 'foot';

    const applyDirectFallback = () => {
      if (cancelled) return;
      const dist = haversineMeters(routeOrigin, routeDestination);
      const speedMps =
        travelMode === 'DRIVING'
          ? 8.3
          : travelMode === 'BICYCLING'
            ? 4.2
            : 1.35;
      const millis = Math.max(60000, Math.round((dist / speedMps) * 1000));

      const line = L.polyline(
        [
          [routeOrigin.lat, routeOrigin.lng],
          [routeDestination.lat, routeDestination.lng],
        ],
        {
          color: '#6F1D3A',
          weight: 5,
          opacity: 0.9,
          dashArray: '8 6',
        }
      ).addTo(routeLayer);

      map.fitBounds(line.getBounds(), {padding: [56, 56], maxZoom: 18});

      onRouteLoading(false);
      onRouteComputed({
        distanceMeters: dist,
        durationMillis: millis,
        distanceText: formatDistance(dist),
        durationText: formatDuration(millis),
        steps: [
          {
            index: 0,
            instruction: 'Dirígete por los andadores internos hacia el destino',
            maneuver: 'STRAIGHT',
            distanceMeters: dist,
            distanceText: formatDistance(dist),
            durationText: formatDuration(millis),
            startLocation: routeOrigin,
            endLocation: routeDestination,
          },
          {
            index: 1,
            instruction: 'Llegada al edificio o punto seleccionado',
            maneuver: 'DESTINATION',
            distanceMeters: 0,
            distanceText: '0 m',
            durationText: '0 min',
            startLocation: routeDestination,
            endLocation: routeDestination,
          },
        ],
      });
    };

    fetch(
      `https://router.project-osrm.org/route/v1/${profile}/${routeOrigin.lng},${routeOrigin.lat};${routeDestination.lng},${routeDestination.lat}?overview=full&geometries=geojson&steps=true`
    )
      .then((res) => {
        if (!res.ok) throw new Error('OSRM error');
        return res.json();
      })
      .then(
        (data: {
          code?: string;
          routes?: Array<{
            distance: number;
            duration: number;
            geometry?: {coordinates?: [number, number][]};
            legs?: Array<{
              steps?: Array<{
                distance: number;
                duration: number;
                name?: string;
                maneuver?: {
                  type?: string;
                  modifier?: string;
                  location?: [number, number];
                };
              }>;
            }>;
          }>;
        }) => {
          if (cancelled) return;
          const route = data.routes?.[0];
          const coords = route?.geometry?.coordinates;
          if (!route || !coords || coords.length === 0) {
            applyDirectFallback();
            return;
          }

          const latLngs: [number, number][] = coords.map(([lng, lat]) => [
            lat,
            lng,
          ]);
          const line = L.polyline(latLngs, {
            color: '#6F1D3A',
            weight: 5,
            opacity: 0.92,
          }).addTo(routeLayer);

          map.fitBounds(line.getBounds(), {padding: [56, 56], maxZoom: 18});

          const rawSteps = route.legs?.[0]?.steps ?? [];
          const steps: RouteStepInfo[] = rawSteps.map((st, idx) => {
            const {instruction, maneuver} = translateOsrmStep(
              st.maneuver?.type,
              st.maneuver?.modifier,
              st.name,
              idx
            );
            const loc = st.maneuver?.location
              ? {lat: st.maneuver.location[1], lng: st.maneuver.location[0]}
              : null;
            return {
              index: idx,
              instruction,
              maneuver,
              distanceMeters: st.distance,
              distanceText: formatDistance(st.distance),
              durationText: formatDuration(st.duration * 1000),
              startLocation: loc,
              endLocation: null,
            };
          });

          onRouteLoading(false);
          onRouteComputed({
            distanceMeters: route.distance,
            durationMillis: route.duration * 1000,
            distanceText: formatDistance(route.distance),
            durationText: formatDuration(route.duration * 1000),
            steps,
          });
        }
      )
      .catch(() => {
        applyDirectFallback();
      });

    return () => {
      cancelled = true;
    };
  }, [
    routeOrigin,
    routeDestination,
    travelMode,
    onRouteComputed,
    onRouteLoading,
    onRouteError,
  ]);

  // Render active guided step marker independently of route calculation
  useEffect(() => {
    const stepLayer = stepLayerRef.current;
    if (!stepLayer) return;
    stepLayer.clearLayers();
    if (activeStepLocation) {
      L.marker([activeStepLocation.lat, activeStepLocation.lng], {
        icon: createBadgeIcon(String(activeStepIndex + 1), '#d97706'),
        zIndexOffset: 1300,
      }).addTo(stepLayer);
    }
  }, [activeStepIndex, activeStepLocation]);

  const handleRecenterCampus = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const pinned = locations
      .filter((l) => l.location !== null)
      .map((l) => [l.location!.lat, l.location!.lng] as [number, number]);

    if (pinned.length > 1) {
      map.fitBounds(L.latLngBounds(pinned), {padding: [48, 48], maxZoom: 18});
    } else if (pinned.length === 1) {
      map.setView(pinned[0], 17, {animate: true});
    } else {
      map.setView(ITD_CAMPUS_CENTER, ITD_DEFAULT_ZOOM, {animate: true});
    }
  }, [locations]);

  const pinnedCount = locations.filter((l) => l.location !== null).length;

  return (
    <div className="absolute inset-0 h-full w-full">
      <div
        ref={containerRef}
        className={`h-full w-full z-0 ${
          mapPickMode !== 'none' ? 'cursor-crosshair' : ''
        }`}
      />

      {/* Map Pick Mode Floating Instruction */}
      {mapPickMode !== 'none' && (
        <div className="pointer-events-auto absolute top-4 left-1/2 z-[500] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 shadow-md">
          <MapPin className="h-4 w-4 shrink-0 text-amber-700" />
          <span className="font-medium">
            {mapPickMode === 'origin'
              ? 'Haz clic en el mapa para fijar el punto de origen'
              : mapPickMode === 'destination'
                ? 'Haz clic en el mapa para fijar el punto de destino'
                : 'Haz clic sobre el edificio en el mapa para guardar sus coordenadas'}
          </span>
          <button
            type="button"
            onClick={onCancelMapPick}
            className="rounded border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Top-Right Map Controls */}
      <div className="absolute top-4 right-4 z-[450] flex flex-col gap-2">
        <button
          type="button"
          onClick={() =>
            setMapTypeId((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'))
          }
          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50 whitespace-nowrap"
        >
          <Layers className="h-4 w-4 text-[#6F1D3A]" />
          {mapTypeId === 'roadmap' ? 'Vista Satélite' : 'Vista Mapa'}
        </button>

        <button
          type="button"
          onClick={handleRecenterCampus}
          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50 whitespace-nowrap"
        >
          <Compass className="h-4 w-4 text-[#6F1D3A]" />
          Centrar Campus ITD
        </button>

        {onQuickPinNewPlace && (
          <button
            type="button"
            onClick={onQuickPinNewPlace}
            className="flex items-center gap-2 rounded-lg border border-[#6F1D3A]/20 bg-[#6F1D3A] px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#58162d] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Ubicar nuevo lugar
          </button>
        )}

        <div className="rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-sm tabular-nums">
          {pinnedCount} de {locations.length} puntos en mapa
        </div>
      </div>

      {/* Selected Building Floating Info Card */}
      {infoLoc && infoLoc.location && (
        <div className="pointer-events-auto absolute bottom-4 left-4 right-4 z-[450] max-w-sm rounded-xl border border-slate-200 bg-white p-3.5 text-slate-900 shadow-lg md:right-auto">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500">
                <span className="font-mono-tabular font-semibold text-[#6F1D3A]">
                  {infoLoc.code}
                </span>{' '}
                · {infoLoc.category}
              </div>
              <h3 className="mt-0.5 text-sm font-bold text-slate-900">
                {infoLoc.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setInfoLoc(null)}
              aria-label="Cerrar tarjeta"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
            {infoLoc.description}
          </p>
          {infoLoc.spaces.length > 0 && (
            <div className="mt-1.5 text-xs font-medium text-slate-700 tabular-nums">
              {infoLoc.spaces.length}{' '}
              {infoLoc.spaces.length === 1
                ? 'área registrada'
                : 'áreas registradas'}
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onStartRouteTo(infoLoc);
                setInfoLoc(null);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[#6F1D3A] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#58162d]"
            >
              <Navigation className="h-3 w-3" />
              Ir aquí
            </button>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${infoLoc.location.lat},${infoLoc.location.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3 w-3" />
              Abrir en Google Maps
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
