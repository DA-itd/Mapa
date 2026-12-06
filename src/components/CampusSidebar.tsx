import {useMemo, useState} from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bike,
  Building2,
  Car,
  CheckCircle2,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  ExternalLink,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Search,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BuildingCategory,
  ComputedRouteResult,
  ResolvedCampusLocation,
  SpaceKind,
  TravelModeOption,
} from '../types/campus';

export type SidebarTab = 'explore' | 'routes' | 'assistant';

export interface RouteEndpoint {
  label: string;
  coords: {lat: number; lng: number};
}

interface CampusSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  locations: ResolvedCampusLocation[];
  selectedLocation: ResolvedCampusLocation | null;
  onSelectLocation: (loc: ResolvedCampusLocation | null) => void;
  onFocusCoords: (coords: {lat: number; lng: number}, zoom?: number) => void;
  onEditBuilding: (loc: ResolvedCampusLocation) => void;
  onRequestPinBuilding: (loc: ResolvedCampusLocation) => void;
  onOpenContribute?: () => void;
  // Routing props
  originEndpoint: RouteEndpoint | null;
  destinationEndpoint: RouteEndpoint | null;
  onSetOriginEndpoint: (ep: RouteEndpoint | null) => void;
  onSetDestinationEndpoint: (ep: RouteEndpoint | null) => void;
  onStartRouteTo: (ep: RouteEndpoint) => void;
  onSwapEndpoints: () => void;
  onPickMapPoint: (target: 'origin' | 'destination') => void;
  travelMode: TravelModeOption;
  onChangeTravelMode: (mode: TravelModeOption) => void;
  computedRoute: ComputedRouteResult | null;
  routeLoading: boolean;
  routeError: string | null;
  guidedActive: boolean;
  onToggleGuided: (active: boolean) => void;
  activeStepIndex: number;
  onSelectStep: (idx: number) => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  // Grounding props
  campusCenter: {lat: number; lng: number} | null;
}

const SEARCH_STOP_WORDS = new Set([
  'edificio',
  'salon',
  'salones',
  'aula',
  'aulas',
  'oficina',
  'oficinas',
  'lab',
  'laboratorio',
  'laboratorios',
  'area',
  'areas',
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'en',
  'a',
  'al',
  'ir',
  'como',
  'llegar',
]);

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function compactAlnum(value: string): string {
  return normalizeSearch(value).replace(/[^a-z0-9]/g, '');
}

function getSearchTokens(query: string): string[] {
  const words = normalizeSearch(query)
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((w) => !SEARCH_STOP_WORDS.has(w));
  return meaningful.length > 0 ? meaningful : words;
}

const QUICK_CAMPUS_ORIGINS: RouteEndpoint[] = [
  {
    label: 'Acceso Sur (Blvd. Felipe Pescador)',
    coords: {lat: 24.0314, lng: -104.6476},
  },
  {
    label: 'Acceso Norte (Av. Jesús García)',
    coords: {lat: 24.0357, lng: -104.6484},
  },
];

const CATEGORIES: Array<'Todos' | BuildingCategory> = [
  'Todos',
  'Académico',
  'Laboratorios',
  'Administrativo',
  'Biblioteca e Información',
  'Deporte y Cultura',
  'Servicios Estudiantiles',
];

function renderManeuverIcon(maneuver: string) {
  const m = maneuver.toUpperCase();
  if (m.includes('LEFT')) {
    return <CornerUpLeft className="h-5 w-5 text-[#6F1D3A]" />;
  }
  if (m.includes('RIGHT')) {
    return <CornerUpRight className="h-5 w-5 text-[#6F1D3A]" />;
  }
  if (m.includes('DESTINATION') || m.includes('ARRIVE')) {
    return <CheckCircle2 className="h-5 w-5 text-emerald-700" />;
  }
  return <ArrowUp className="h-5 w-5 text-[#6F1D3A]" />;
}

export function CampusSidebar({
  activeTab,
  onTabChange,
  locations,
  selectedLocation,
  onSelectLocation,
  onFocusCoords,
  onEditBuilding,
  onOpenContribute,
  originEndpoint,
  destinationEndpoint,
  onSetOriginEndpoint,
  onSetDestinationEndpoint,
  onStartRouteTo,
  onSwapEndpoints,
  onPickMapPoint,
  travelMode,
  onChangeTravelMode,
  computedRoute,
  routeLoading,
  routeError,
  guidedActive,
  onToggleGuided,
  activeStepIndex,
  onSelectStep,
  voiceEnabled,
  onToggleVoice,
}: CampusSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [destSearchQuery, setDestSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<
    'Todos' | BuildingCategory
  >('Todos');
  const [spaceKindFilter, setSpaceKindFilter] = useState<'Todos' | SpaceKind>(
    'Todos'
  );
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const pinnedLocations = useMemo(
    () => locations.filter((l) => l.location !== null),
    [locations]
  );

  const searchResults = useMemo(() => {
    const tokens = getSearchTokens(searchQuery);
    const results: Array<{
      loc: ResolvedCampusLocation;
      matchedSpaces: ResolvedCampusLocation['spaces'];
    }> = [];

    for (const loc of locations) {
      if (selectedCategory !== 'Todos' && loc.category !== selectedCategory) {
        continue;
      }
      if (tokens.length === 0) {
        results.push({loc, matchedSpaces: []});
        continue;
      }

      const headerNorm = normalizeSearch(
        `${loc.code} ${loc.name} ${loc.category} ${loc.description} ${loc.accessibilityNotes ?? ''}`
      );
      const headerCompact = compactAlnum(`${loc.code}${loc.name}`);

      const matchedSpaces = loc.spaces.filter((sp) => {
        const spNorm = normalizeSearch(
          `${sp.code} ${sp.name} ${sp.kind} ${sp.floor} ${sp.notes ?? ''}`
        );
        const spCompact = compactAlnum(`${sp.code}${sp.name}`);
        return tokens.every(
          (t) =>
            spNorm.includes(t) ||
            spCompact.includes(compactAlnum(t)) ||
            headerNorm.includes(t)
        );
      });

      const allTokensInCombined = tokens.every((t) => {
        const tCompact = compactAlnum(t);
        if (headerNorm.includes(t) || (tCompact && headerCompact.includes(tCompact))) {
          return true;
        }
        return loc.spaces.some((sp) => {
          const spNorm = normalizeSearch(
            `${sp.code} ${sp.name} ${sp.kind} ${sp.floor} ${sp.notes ?? ''}`
          );
          const spCompact = compactAlnum(`${sp.code}${sp.name}`);
          return spNorm.includes(t) || (tCompact && spCompact.includes(tCompact));
        });
      });

      if (allTokensInCombined || matchedSpaces.length > 0) {
        results.push({loc, matchedSpaces});
      }
    }
    return results;
  }, [locations, searchQuery, selectedCategory]);

  const routeSearchResults = useMemo(() => {
    const tokens = getSearchTokens(destSearchQuery);
    if (tokens.length === 0) return [];

    const items: Array<{
      key: string;
      label: string;
      sublabel: string;
      loc: ResolvedCampusLocation;
    }> = [];

    for (const loc of locations) {
      const headerNorm = normalizeSearch(
        `${loc.code} ${loc.name} ${loc.category} ${loc.description}`
      );
      const headerCompact = compactAlnum(`${loc.code}${loc.name}`);

      for (const sp of loc.spaces) {
        const spNorm = normalizeSearch(
          `${sp.code} ${sp.name} ${sp.kind} ${sp.floor} ${headerNorm}`
        );
        const spCompact = compactAlnum(`${sp.code}${sp.name}`);
        const matches = tokens.every(
          (t) =>
            spNorm.includes(t) ||
            (compactAlnum(t) && spCompact.includes(compactAlnum(t)))
        );
        if (matches) {
          items.push({
            key: `${loc.id}-${sp.id}`,
            label: `${sp.code} — ${sp.name}`,
            sublabel: `${loc.code} · ${loc.name} (${sp.floor})`,
            loc,
          });
        }
      }

      const buildingMatches = tokens.every(
        (t) =>
          headerNorm.includes(t) ||
          (compactAlnum(t) && headerCompact.includes(compactAlnum(t)))
      );
      if (buildingMatches) {
        items.push({
          key: `b-${loc.id}`,
          label: `${loc.code} — ${loc.name}`,
          sublabel: loc.category,
          loc,
        });
      }
    }

    return items.slice(0, 12);
  }, [locations, destSearchQuery]);

  const handleRequestGpsOrigin = () => {
    if (!navigator.geolocation) {
      setGpsError('Tu navegador no soporta geolocalización.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        onSetOriginEndpoint({
          label: 'Mi ubicación actual (GPS)',
          coords,
        });
        onFocusCoords(coords, 17);
      },
      () => {
        setGpsLoading(false);
        setGpsError(
          'No se pudo obtener tu ubicación. Puedes elegir un edificio o tocar el mapa.'
        );
      },
      {enableHighAccuracy: true, timeout: 10000}
    );
  };

  const activeStep = computedRoute?.steps?.[activeStepIndex] ?? null;

  return (
    <aside className="flex h-full w-full flex-col border-r border-slate-200 bg-white md:w-[400px] lg:w-[430px] shrink-0">
      {/* Bold 2-Tab Mobile-First Switcher */}
      <div className="border-b border-slate-200 px-3.5 py-2.5">
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onTabChange('explore')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'explore'
                ? 'bg-[#6F1D3A] text-white shadow-sm'
                : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Buscar lugar
          </button>
          <button
            type="button"
            onClick={() => onTabChange('routes')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'routes'
                ? 'bg-[#6F1D3A] text-white shadow-sm'
                : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            Cómo llegar
          </button>
        </div>
      </div>

      {/* Main Scrollable Body */}
      <div className="flex-1 overflow-y-auto">
        {activeTab !== 'routes' && (
          <>
            {selectedLocation ? (
              <div className="p-4">
                <button
                  type="button"
                  onClick={() => onSelectLocation(null)}
                  className="mb-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Volver al listado
                </button>

                <div className="border-b border-slate-200 pb-4">
                  <div className="text-xs font-medium text-slate-500">
                    <span className="font-mono-tabular font-bold text-[#6F1D3A]">
                      {selectedLocation.code}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{selectedLocation.category}</span>
                  </div>

                  <h2 className="mt-1 text-lg font-bold text-slate-900">
                    {selectedLocation.name}
                  </h2>

                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {selectedLocation.description}
                  </p>

                  {selectedLocation.accessibilityNotes && (
                    <p className="mt-2 text-xs text-slate-600">
                      Accesibilidad: {selectedLocation.accessibilityNotes}
                    </p>
                  )}

                  {selectedLocation.location ? (
                    <div className="mt-3.5 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onStartRouteTo({
                              label: selectedLocation.name,
                              coords: selectedLocation.location!,
                            });
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6F1D3A] px-3 py-2.5 text-xs font-bold text-white shadow-md hover:bg-[#58162d] whitespace-nowrap"
                        >
                          <Navigation className="h-4 w-4" />
                          Cómo llegar aquí
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSetOriginEndpoint({
                              label: selectedLocation.name,
                              coords: selectedLocation.location!,
                            });
                            onTabChange('routes');
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 whitespace-nowrap"
                        >
                          <MapPin className="h-4 w-4" />
                          Salir desde aquí
                        </button>
                      </div>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${selectedLocation.location.lat},${selectedLocation.location.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm hover:bg-slate-50"
                      >
                        <ExternalLink className="h-4 w-4 text-emerald-700" />
                        Abrir en Google Maps
                      </a>
                    </div>
                  ) : (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                      Ubicación GPS pendiente de registro en campo.
                    </div>
                  )}
                </div>

                {/* Interior Spaces: Aulas, Oficinas y Laboratorios */}
                <div className="pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Salones, Oficinas y Labs
                      </h3>
                      <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                        {selectedLocation.spaces.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditBuilding(selectedLocation)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-[#6F1D3A]"
                    >
                      <Plus className="h-3 w-3" />
                      Agregar aula
                    </button>
                  </div>

                  {selectedLocation.spaces.length > 0 && (
                    <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
                      {(
                        [
                          'Todos',
                          'Aula',
                          'Laboratorio',
                          'Oficina',
                          'Servicio',
                          'Auditorio',
                        ] as const
                      ).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => setSpaceKindFilter(kind)}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            spaceKindFilter === kind
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {kind}
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedLocation.spaces.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                      Aún no hay salones u oficinas detallados en este edificio.
                    </div>
                  ) : (
                    <div className="mt-3 divide-y divide-slate-200 border-t border-b border-slate-200">
                      {selectedLocation.spaces
                        .filter(
                          (sp) =>
                            spaceKindFilter === 'Todos' ||
                            sp.kind === spaceKindFilter
                        )
                        .map((sp) => (
                          <div key={sp.id} className="py-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-sm font-semibold text-slate-900">
                                    {sp.name}
                                  </span>
                                  <span className="font-mono-tabular shrink-0 text-xs font-semibold text-[#6F1D3A]">
                                    {sp.code}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500">
                                  <span>{sp.kind}</span>
                                  <span className="mx-1.5" aria-hidden="true">
                                    ·
                                  </span>
                                  <span>{sp.floor}</span>
                                  {sp.schedule && (
                                    <>
                                      <span className="mx-1.5" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="tabular-nums">
                                        {sp.schedule}
                                      </span>
                                    </>
                                  )}
                                </div>
                                {sp.notes && (
                                  <p className="mt-1 text-xs text-slate-600">
                                    {sp.notes}
                                  </p>
                                )}
                              </div>
                              {selectedLocation.location && (
                                <button
                                  type="button"
                                  title="Trazar ruta hacia este espacio"
                                  onClick={() =>
                                    onStartRouteTo({
                                      label: `${sp.code} — ${sp.name} (${selectedLocation.code})`,
                                      coords: selectedLocation.location!,
                                    })
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#6F1D3A] px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#58162d] whitespace-nowrap"
                                >
                                  <Navigation className="h-3 w-3" />
                                  Ir aquí
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-3.5 sm:p-4">
                {/* Mobile-Friendly Search Input */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6F1D3A]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar salón (ej. A7, SC1), edificio u oficina..."
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-9 pl-10 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#6F1D3A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6F1D3A]/15"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Category Filter Tabs */}
                <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        selectedCategory === cat
                          ? 'bg-[#6F1D3A] text-white shadow-sm'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Summary Count */}
                <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
                  <span className="tabular-nums">
                    {searchResults.length}{' '}
                    {searchResults.length === 1
                      ? 'lugar encontrado'
                      : 'lugares encontrados'}
                  </span>
                  <span className="tabular-nums">
                    {pinnedLocations.length} en mapa
                  </span>
                </div>

                {/* Building Cards List */}
                <div className="mt-2 divide-y divide-slate-200 border-t border-slate-200">
                  {searchResults.length === 0 ? (
                    <div className="py-8 text-center">
                      <Building2 className="mx-auto h-7 w-7 text-slate-300" />
                      <p className="mt-2 text-sm font-semibold text-slate-700">
                        Sin coincidencias
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Intenta con otro salón, sigla o edificio.
                      </p>
                    </div>
                  ) : (
                    searchResults.map(({loc, matchedSpaces}) => (
                      <div
                        key={loc.id}
                        className="group py-3 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectLocation(loc);
                              if (loc.location) {
                                onFocusCoords(loc.location, 18);
                              }
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                              <span className="font-mono-tabular font-bold text-[#6F1D3A]">
                                {loc.code}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{loc.category}</span>
                              {loc.spaces.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums shrink-0 font-medium text-slate-600">
                                    {loc.spaces.length} áreas
                                  </span>
                                </>
                              )}
                            </div>
                            <h3 className="mt-0.5 text-sm font-bold text-slate-900 group-hover:text-[#6F1D3A]">
                              {loc.name}
                            </h3>
                            <p className="mt-0.5 line-clamp-1 text-xs text-slate-600">
                              {loc.description}
                            </p>
                          </button>

                          {loc.location ? (
                            <button
                              type="button"
                              title="Cómo llegar aquí"
                              onClick={() =>
                                onStartRouteTo({
                                  label: loc.name,
                                  coords: loc.location!,
                                })
                              }
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#6F1D3A] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#58162d] whitespace-nowrap"
                            >
                              <Navigation className="h-3.5 w-3.5" />
                              Ir
                            </button>
                          ) : (
                            <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                              Sin GPS
                            </span>
                          )}
                        </div>

                        {/* Matched interior rooms/offices when searching */}
                        {matchedSpaces.length > 0 && (
                          <div className="mt-2 space-y-1.5 border-l-2 border-[#6F1D3A]/40 pl-2.5">
                            {matchedSpaces.slice(0, 3).map((sp) => (
                              <div
                                key={sp.id}
                                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                              >
                                <div className="min-w-0 truncate text-slate-800">
                                  <span className="font-mono-tabular font-bold text-[#6F1D3A]">
                                    {sp.code}
                                  </span>{' '}
                                  · {sp.name} ({sp.floor})
                                </div>
                                {loc.location && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onStartRouteTo({
                                        label: `${sp.code} — ${sp.name} (${loc.code})`,
                                        coords: loc.location!,
                                      })
                                    }
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#6F1D3A] px-2.5 py-1 text-[11px] font-bold text-white shadow-sm hover:bg-[#58162d] whitespace-nowrap"
                                  >
                                    Ir aquí
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {onOpenContribute && (
                  <div className="pt-3 pb-1 text-center">
                    <button
                      type="button"
                      onClick={onOpenContribute}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-[#6F1D3A]"
                    >
                      <Plus className="h-3 w-3" />
                      Agregar edificio o aula
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'routes' && (
          <div className="p-3.5 sm:p-4">
            {/* Origin Selector */}
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    Origen (A)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleRequestGpsOrigin}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-800"
                    >
                      <LocateFixed className="h-3 w-3" />
                      {gpsLoading ? 'Buscando...' : 'Mi GPS'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onPickMapPoint('origin')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Crosshair className="h-3 w-3" />
                      Tocar mapa
                    </button>
                  </div>
                </div>
                <select
                  value={
                    pinnedLocations.find(
                      (l) =>
                        l.location?.lat === originEndpoint?.coords.lat &&
                        l.location?.lng === originEndpoint?.coords.lng
                    )?.id ?? ''
                  }
                  onChange={(e) => {
                    const found = pinnedLocations.find(
                      (l) => l.id === e.target.value
                    );
                    if (found?.location) {
                      onSetOriginEndpoint({
                        label: found.name,
                        coords: found.location,
                      });
                    }
                  }}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#6F1D3A] focus:bg-white focus:outline-none"
                >
                  <option value="">
                    {originEndpoint
                      ? originEndpoint.label
                      : 'Selecciona punto de salida...'}
                  </option>
                  {pinnedLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.code} — {loc.name}
                    </option>
                  ))}
                </select>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {QUICK_CAMPUS_ORIGINS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => onSetOriginEndpoint(preset)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#6F1D3A] hover:bg-white"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {gpsError && (
                  <p className="mt-1 text-xs text-amber-800">{gpsError}</p>
                )}
              </div>

              {/* Swap Button */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onSwapEndpoints}
                  disabled={!originEndpoint && !destinationEndpoint}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ArrowDownUp className="h-3.5 w-3.5" />
                  Intercambiar A ↔ B
                </button>
              </div>

              {/* Destination Selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    Destino (B)
                  </label>
                  <button
                    type="button"
                    onClick={() => onPickMapPoint('destination')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Crosshair className="h-3 w-3" />
                    Tocar mapa
                  </button>
                </div>
                <div className="relative mt-1.5">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6F1D3A]" />
                  <input
                    type="text"
                    value={destSearchQuery}
                    onChange={(e) => setDestSearchQuery(e.target.value)}
                    placeholder="Buscar salón, edificio u oficina..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-8 pl-9 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#6F1D3A] focus:outline-none"
                  />
                  {destSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setDestSearchQuery('')}
                      aria-label="Limpiar destino"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {destSearchQuery.trim() && (
                  <div className="mt-1 max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                    {routeSearchResults.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-slate-500">
                        Sin coincidencias en el directorio del campus.
                      </div>
                    ) : (
                      routeSearchResults.map((item) =>
                        item.loc.location ? (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => {
                              onStartRouteTo({
                                label: item.label,
                                coords: item.loc.location!,
                              });
                              setDestSearchQuery('');
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-slate-900">
                                {item.label}
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {item.sublabel}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-lg bg-[#6F1D3A] px-2.5 py-1 text-[11px] font-bold text-white">
                              Ir
                            </span>
                          </button>
                        ) : (
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-left"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-slate-700">
                                {item.label}
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {item.sublabel} · Sin GPS aún
                              </div>
                            </div>
                          </div>
                        )
                      )
                    )}
                  </div>
                )}
                <select
                  value={
                    pinnedLocations.find(
                      (l) =>
                        l.location?.lat === destinationEndpoint?.coords.lat &&
                        l.location?.lng === destinationEndpoint?.coords.lng
                    )?.id ?? ''
                  }
                  onChange={(e) => {
                    const found = pinnedLocations.find(
                      (l) => l.id === e.target.value
                    );
                    if (found?.location) {
                      onStartRouteTo({
                        label: found.name,
                        coords: found.location,
                      });
                    }
                  }}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#6F1D3A] focus:bg-white focus:outline-none"
                >
                  <option value="">
                    {destinationEndpoint
                      ? destinationEndpoint.label
                      : 'O elige un edificio del listado...'}
                  </option>
                  {pinnedLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.code} — {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Travel Mode Segmented Control */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => onChangeTravelMode('WALKING')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                    travelMode === 'WALKING'
                      ? 'bg-[#6F1D3A] text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <Footprints className="h-3.5 w-3.5" />A pie
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTravelMode('BICYCLING')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                    travelMode === 'BICYCLING'
                      ? 'bg-[#6F1D3A] text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <Bike className="h-3.5 w-3.5" />
                  Bici
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTravelMode('DRIVING')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                    travelMode === 'DRIVING'
                      ? 'bg-[#6F1D3A] text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <Car className="h-3.5 w-3.5" />
                  Auto
                </button>
              </div>
            </div>

            {/* Route State Display */}
            {routeLoading && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs font-semibold text-slate-600">
                Calculando ruta paso a paso...
              </div>
            )}

            {routeError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {routeError}
              </div>
            )}

            {computedRoute && !routeLoading && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono-tabular text-lg font-bold text-slate-900">
                      {computedRoute.durationText}
                    </div>
                    <div className="font-mono-tabular text-xs text-slate-500">
                      Distancia total: {computedRoute.distanceText} ·{' '}
                      {computedRoute.steps.length} pasos
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleVoice}
                      title={
                        voiceEnabled
                          ? 'Silenciar indicaciones por voz'
                          : 'Activar indicaciones por voz'
                      }
                      className={`rounded-lg border p-2 ${
                        voiceEnabled
                          ? 'border-[#6F1D3A] bg-[#6F1D3A]/10 text-[#6F1D3A]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {voiceEnabled ? (
                        <Volume2 className="h-4 w-4" />
                      ) : (
                        <VolumeX className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleGuided(!guidedActive)}
                      className={`rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap ${
                        guidedActive
                          ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                          : 'bg-[#6F1D3A] text-white hover:bg-[#58162d]'
                      }`}
                    >
                      {guidedActive ? 'Detener guía' : 'Iniciar guía'}
                    </button>
                  </div>
                </div>

                {destinationEndpoint && (
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&${
                      originEndpoint
                        ? `origin=${originEndpoint.coords.lat},${originEndpoint.coords.lng}&`
                        : ''
                    }destination=${destinationEndpoint.coords.lat},${destinationEndpoint.coords.lng}&travelmode=${
                      travelMode === 'DRIVING'
                        ? 'driving'
                        : travelMode === 'BICYCLING'
                          ? 'bicycling'
                          : 'walking'
                    }`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 shadow-sm hover:bg-slate-50"
                  >
                    <ExternalLink className="h-4 w-4 text-emerald-700" />
                    Abrir ruta en Google Maps
                  </a>
                )}

                {/* Active Guided Step Card */}
                {guidedActive && activeStep && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                      <span className="font-mono-tabular">
                        Paso {activeStepIndex + 1} de{' '}
                        {computedRoute.steps.length}
                      </span>
                      <span className="font-mono-tabular text-[#6F1D3A]">
                        {activeStep.distanceText}
                      </span>
                    </div>
                    <div className="mt-2 flex items-start gap-3">
                      <div className="mt-0.5 rounded-md border border-slate-200 bg-white p-2">
                        {renderManeuverIcon(activeStep.maneuver)}
                      </div>
                      <p className="text-sm font-semibold leading-snug text-slate-900">
                        {activeStep.instruction}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={activeStepIndex <= 0}
                        onClick={() => onSelectStep(activeStepIndex - 1)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Anterior
                      </button>
                      <button
                        type="button"
                        disabled={
                          activeStepIndex >= computedRoute.steps.length - 1
                        }
                        onClick={() => onSelectStep(activeStepIndex + 1)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#6F1D3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#58162d] disabled:opacity-40"
                      >
                        Siguiente
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {computedRoute.steps.length > 0 && (
                  <div className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
                    {computedRoute.steps.map((step, idx) => {
                      const isCurrent = guidedActive && idx === activeStepIndex;
                      return (
                        <button
                          key={step.index}
                          type="button"
                          onClick={() => {
                            if (!guidedActive) onToggleGuided(true);
                            onSelectStep(idx);
                          }}
                          className={`flex w-full items-start gap-3 py-2.5 text-left transition-colors ${
                            isCurrent ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`font-mono-tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              isCurrent
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium leading-relaxed text-slate-900">
                              {step.instruction}
                            </div>
                            <div className="font-mono-tabular mt-0.5 text-[11px] text-slate-500">
                              {step.distanceText} · {step.durationText}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
