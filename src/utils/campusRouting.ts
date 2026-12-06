import type {RouteStepInfo} from '../types/campus';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

const CAMPUS_BOUNDS = {
  minLat: 24.0303,
  maxLat: 24.0390,
  minLng: -104.6510,
  maxLng: -104.6435,
};

const BLVD_PESCADOR_LAT = 24.0341;

// Stadium oval interior in Unidad Sur (avoids drawing walking line right across the track/field)
const STADIUM_BOX = {
  minLat: 24.03185,
  maxLat: 24.03282,
  minLng: -104.64690,
  maxLng: -104.64595,
};

const STADIUM_WALKWAY_CORNERS: LatLngPoint[] = [
  {lat: 24.03158, lng: -104.64695}, // SW corner (near Edificio A / Plaza)
  {lat: 24.03160, lng: -104.64588}, // SE corner (near Edificio D / O)
  {lat: 24.03292, lng: -104.64698}, // NW corner (near Edificio V / W)
  {lat: 24.03292, lng: -104.64585}, // NE corner (near Gimnasio)
];

const CROSSING_SUR: LatLngPoint = {lat: 24.03372, lng: -104.64758};
const CROSSING_NORTE: LatLngPoint = {lat: 24.03435, lng: -104.64765};

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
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

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.max(1, Math.round(meters))} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatDuration(millis: number): string {
  const mins = Math.max(1, Math.round(millis / 60000));
  if (mins < 60) {
    return `${mins} min`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs} h ${rem} min`;
}

export function isInsideItdCampus(pt: LatLngPoint): boolean {
  return (
    pt.lat >= CAMPUS_BOUNDS.minLat &&
    pt.lat <= CAMPUS_BOUNDS.maxLat &&
    pt.lng >= CAMPUS_BOUNDS.minLng &&
    pt.lng <= CAMPUS_BOUNDS.maxLng
  );
}

function getCardinalSpanish(from: LatLngPoint, to: LatLngPoint): string {
  const dLat = to.lat - from.lat;
  const dLng = to.lng - from.lng;
  const angle = (Math.atan2(dLng, dLat) * 180) / Math.PI; // 0 = north, 90 = east
  const deg = (angle + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return 'el norte';
  if (deg < 67.5) return 'el noreste';
  if (deg < 112.5) return 'el este';
  if (deg < 157.5) return 'el sureste';
  if (deg < 202.5) return 'el sur';
  if (deg < 247.5) return 'el suroeste';
  if (deg < 292.5) return 'el oeste';
  return 'el noroeste';
}

function segmentIntersectsStadium(a: LatLngPoint, b: LatLngPoint): boolean {
  const steps = 16;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const lat = a.lat + (b.lat - a.lat) * t;
    const lng = a.lng + (b.lng - a.lng) * t;
    if (
      lat >= STADIUM_BOX.minLat &&
      lat <= STADIUM_BOX.maxLat &&
      lng >= STADIUM_BOX.minLng &&
      lng <= STADIUM_BOX.maxLng
    ) {
      return true;
    }
  }
  return false;
}

function routeWithinUnidadSur(a: LatLngPoint, b: LatLngPoint): LatLngPoint[] {
  if (!segmentIntersectsStadium(a, b)) {
    return [a, b];
  }

  // Dijkstra across [a, SW, SE, NW, NE, b]
  const nodes: LatLngPoint[] = [a, ...STADIUM_WALKWAY_CORNERS, b];
  const n = nodes.length;
  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const prev = new Array<number>(n).fill(-1);
  const visited = new Array<boolean>(n).fill(false);
  dist[0] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && (u === -1 || dist[i] < dist[u])) {
        u = i;
      }
    }
    if (u === -1 || dist[u] === Number.POSITIVE_INFINITY) break;
    visited[u] = true;
    if (u === n - 1) break;

    for (let v = 0; v < n; v++) {
      if (visited[v] || u === v) continue;
      if (segmentIntersectsStadium(nodes[u], nodes[v])) continue;
      const w = haversineMeters(nodes[u], nodes[v]);
      if (dist[u] + w < dist[v]) {
        dist[v] = dist[u] + w;
        prev[v] = u;
      }
    }
  }

  if (prev[n - 1] === -1) {
    return [a, b];
  }

  const path: LatLngPoint[] = [];
  for (let cur = n - 1; cur !== -1; cur = prev[cur]) {
    path.unshift(nodes[cur]);
  }
  return path;
}

export function buildCampusWalkingRoute(
  origin: LatLngPoint,
  destination: LatLngPoint
): {
  points: LatLngPoint[];
  distanceMeters: number;
  durationMillis: number;
  steps: RouteStepInfo[];
} {
  const originSur = origin.lat < BLVD_PESCADOR_LAT;
  const destSur = destination.lat < BLVD_PESCADOR_LAT;
  const walkingSpeedMps = 1.35;

  let points: LatLngPoint[];

  if (originSur && destSur) {
    points = routeWithinUnidadSur(origin, destination);
  } else if (!originSur && !destSur) {
    points = [origin, destination];
  } else if (originSur && !destSur) {
    const surPart = routeWithinUnidadSur(origin, CROSSING_SUR);
    points = [...surPart, CROSSING_NORTE, destination];
  } else {
    const surPart = routeWithinUnidadSur(CROSSING_SUR, destination);
    points = [origin, CROSSING_NORTE, ...surPart];
  }

  // Deduplicate near-identical consecutive points (< 3m)
  const cleanPoints: LatLngPoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (haversineMeters(cleanPoints[cleanPoints.length - 1], points[i]) >= 3) {
      cleanPoints.push(points[i]);
    }
  }
  if (cleanPoints.length === 1) {
    cleanPoints.push(destination);
  }

  let totalDist = 0;
  const steps: RouteStepInfo[] = [];

  for (let i = 0; i < cleanPoints.length - 1; i++) {
    const p1 = cleanPoints[i];
    const p2 = cleanPoints[i + 1];
    const segDist = haversineMeters(p1, p2);
    totalDist += segDist;
    const segMillis = Math.max(15000, Math.round((segDist / walkingSpeedMps) * 1000));
    const dir = getCardinalSpanish(p1, p2);

    const isCrossBoulevard =
      (p1 === CROSSING_SUR && p2 === CROSSING_NORTE) ||
      (p1 === CROSSING_NORTE && p2 === CROSSING_SUR);

    const instruction = isCrossBoulevard
      ? `Cruza Blvd. Felipe Pescador hacia ${p2 === CROSSING_NORTE ? 'Unidad Norte' : 'Unidad Sur'}`
      : i === 0 && cleanPoints.length > 2
        ? `Camina hacia ${dir} por los andadores del campus`
        : i === cleanPoints.length - 2
          ? `Avanza hacia ${dir} rumbo al punto de destino (B)`
          : `Continúa hacia ${dir} por el andador peatonal`;

    steps.push({
      index: i,
      instruction,
      maneuver: i === 0 ? 'STRAIGHT' : 'STRAIGHT',
      distanceMeters: segDist,
      distanceText: formatDistance(segDist),
      durationText: formatDuration(segMillis),
      startLocation: p1,
      endLocation: p2,
    });
  }

  steps.push({
    index: steps.length,
    instruction: 'Has llegado a tu destino (B)',
    maneuver: 'DESTINATION',
    distanceMeters: 0,
    distanceText: '0 m',
    durationText: '0 min',
    startLocation: destination,
    endLocation: destination,
  });

  const durationMillis = Math.max(
    60000,
    Math.round((totalDist / walkingSpeedMps) * 1000)
  );

  return {
    points: cleanPoints,
    distanceMeters: totalDist,
    durationMillis,
    steps,
  };
}
