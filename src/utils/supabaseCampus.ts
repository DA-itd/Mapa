import {createClient, type SupabaseClient} from '@supabase/supabase-js';
import type {
  BuildingCategory,
  CampusBuildingEntry,
  CampusSpace,
  SpaceKind,
} from '../types/campus';
import {
  sanitizeFirestoreId,
  type CloudBuildingDoc,
  type CloudSpaceDoc,
} from './firestoreCampus';

export interface SupabaseCloudUser {
  uid: string;
  email: string;
  displayName: string;
}

interface SupabaseBuildingRow {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  match_keywords: string[] | null;
  place_id: string | null;
  custom_lat: number | null;
  custom_lng: number | null;
  accessibility_notes: string | null;
  updated_by: string | null;
  created_by_uid: string | null;
  updated_by_uid: string | null;
  updated_at: string | null;
}

interface SupabaseSpaceRow {
  id: string;
  building_id: string;
  code: string;
  name: string;
  kind: string;
  floor: string | null;
  schedule: string | null;
  notes: string | null;
  created_by_name: string | null;
  created_by_uid: string | null;
  updated_at: string | null;
}

const VALID_CATEGORIES: BuildingCategory[] = [
  'Académico',
  'Laboratorios',
  'Administrativo',
  'Biblioteca e Información',
  'Deporte y Cultura',
  'Servicios Estudiantiles',
];

const VALID_SPACE_KINDS: SpaceKind[] = [
  'Aula',
  'Laboratorio',
  'Oficina',
  'Servicio',
  'Auditorio',
];

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

export function hasValidSupabaseConfig(
  url?: string | null,
  anonKey?: string | null
): boolean {
  const cleanUrl = (url ?? '').trim();
  const cleanKey = (anonKey ?? '').trim();
  return /^https?:\/\/.+/i.test(cleanUrl) && cleanKey.length > 15;
}

export function initSupabaseClient(
  url?: string | null,
  anonKey?: string | null
): SupabaseClient | null {
  const envUrl =
    url?.trim() ||
    ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').trim();
  const envKey =
    anonKey?.trim() ||
    ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim();

  if (!hasValidSupabaseConfig(envUrl, envKey)) {
    return null;
  }

  const configKey = `${envUrl}|${envKey}`;
  if (cachedClient && cachedConfigKey === configKey) {
    return cachedClient;
  }

  cachedConfigKey = configKey;
  cachedClient = createClient(envUrl, envKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return cachedClient;
}

export function getSupabaseClient(): SupabaseClient | null {
  return cachedClient ?? initSupabaseClient();
}

function clampString(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

function sanitizeLatLng(
  coords: {lat: number; lng: number} | null | undefined
): {lat: number; lng: number} | null {
  if (!coords) return null;
  if (
    typeof coords.lat !== 'number' ||
    typeof coords.lng !== 'number' ||
    !Number.isFinite(coords.lat) ||
    !Number.isFinite(coords.lng) ||
    coords.lat < -90 ||
    coords.lat > 90 ||
    coords.lng < -180 ||
    coords.lng > 180
  ) {
    return null;
  }
  return {
    lat: Number(coords.lat.toFixed(7)),
    lng: Number(coords.lng.toFixed(7)),
  };
}

function normalizeSpaceKey(sp: Pick<CampusSpace, 'code' | 'name' | 'floor'>): string {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  return `${norm(sp.code)}|${norm(sp.name)}|${norm(sp.floor)}`;
}

function rowToCloudBuilding(row: SupabaseBuildingRow): CloudBuildingDoc {
  const category = VALID_CATEGORIES.includes(row.category as BuildingCategory)
    ? (row.category as BuildingCategory)
    : 'Académico';
  const hasCoords =
    typeof row.custom_lat === 'number' &&
    typeof row.custom_lng === 'number' &&
    Number.isFinite(row.custom_lat) &&
    Number.isFinite(row.custom_lng);

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category,
    description: row.description ?? '',
    matchKeywords: Array.isArray(row.match_keywords) ? row.match_keywords : [],
    placeId: row.place_id ?? undefined,
    customLatLng: hasCoords
      ? {lat: row.custom_lat as number, lng: row.custom_lng as number}
      : null,
    accessibilityNotes: row.accessibility_notes ?? undefined,
    visibility: 'public',
    updatedBy: row.updated_by ?? undefined,
    createdByUid: row.created_by_uid ?? '',
    updatedByUid: row.updated_by_uid ?? '',
    updatedAt: row.updated_at ?? undefined,
  };
}

function rowToCloudSpace(row: SupabaseSpaceRow): CloudSpaceDoc {
  const kind = VALID_SPACE_KINDS.includes(row.kind as SpaceKind)
    ? (row.kind as SpaceKind)
    : 'Aula';
  return {
    id: row.id,
    buildingId: row.building_id,
    code: row.code,
    name: row.name,
    kind,
    floor: row.floor ?? 'Planta Baja',
    schedule: row.schedule ?? undefined,
    notes: row.notes ?? undefined,
    visibility: 'public',
    createdByName: row.created_by_name ?? undefined,
    createdByUid: row.created_by_uid ?? '',
    updatedAt: row.updated_at ?? undefined,
  };
}

function buildBuildingRow(
  building: CampusBuildingEntry,
  uid: string,
  displayName: string | undefined,
  existingDoc?: CloudBuildingDoc
): Record<string, unknown> {
  const id = sanitizeFirestoreId(building.id, 'itd');
  const code = clampString(building.code, 20) || 'ITD';
  const name = clampString(building.name, 140) || code;
  const category = VALID_CATEGORIES.includes(building.category)
    ? building.category
    : 'Académico';
  const description = clampString(building.description, 600);
  const matchKeywords = (building.matchKeywords ?? [])
    .map((kw) => clampString(kw, 60))
    .filter((kw) => kw.length > 0)
    .slice(0, 15);
  const customLatLng = sanitizeLatLng(building.customLatLng);
  const updatedByLabel = clampString(
    building.updatedBy || displayName || 'Brigada ITD',
    80
  );

  return {
    id,
    code,
    name,
    category,
    description,
    match_keywords: matchKeywords,
    place_id: building.placeId ? clampString(building.placeId, 160) : null,
    custom_lat: customLatLng ? customLatLng.lat : null,
    custom_lng: customLatLng ? customLatLng.lng : null,
    accessibility_notes: building.accessibilityNotes
      ? clampString(building.accessibilityNotes, 300)
      : null,
    updated_by: updatedByLabel || null,
    created_by_uid: existingDoc?.createdByUid || uid,
    updated_by_uid: uid,
    updated_at: new Date().toISOString(),
  };
}

function buildSpaceRow(
  space: CampusSpace,
  buildingId: string,
  uid: string,
  displayName: string | undefined,
  existingDoc?: CloudSpaceDoc
): Record<string, unknown> {
  const id = sanitizeFirestoreId(space.id, 'sp');
  const cleanBuildingId = sanitizeFirestoreId(buildingId, 'itd');
  const code = clampString(space.code, 30) || 'S/N';
  const kind = VALID_SPACE_KINDS.includes(space.kind) ? space.kind : 'Aula';
  const name = clampString(space.name, 140) || `${kind} ${code}`;
  const floor = clampString(space.floor, 50) || 'Planta Baja';

  return {
    id,
    building_id: cleanBuildingId,
    code,
    name,
    kind,
    floor,
    schedule: clampString(space.schedule, 120) || null,
    notes: clampString(space.notes, 300) || null,
    created_by_name: clampString(displayName || 'Brigada ITD', 80) || null,
    created_by_uid: existingDoc?.createdByUid || uid,
    updated_at: new Date().toISOString(),
  };
}

function formatSupabaseError(err: unknown): string {
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as {message: unknown}).message)
      : String(err);

  if (
    msg.includes('relation') &&
    (msg.includes('does not exist') || msg.includes('campus_buildings'))
  ) {
    return 'Falta crear las tablas en Supabase (ejecuta supabase/schema.sql en el SQL Editor de tu proyecto).';
  }
  if (msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'Supabase rechazó la escritura por permisos. Inicia sesión con tu cuenta de Brigada.';
  }
  return 'No se pudo sincronizar con Supabase en este momento.';
}

export function subscribeSupabaseAuth(
  client: SupabaseClient,
  onChange: (user: SupabaseCloudUser | null) => void
): () => void {
  let active = true;

  const mapUser = (
    raw: {id: string; email?: string | null; user_metadata?: Record<string, unknown>} | null
  ): SupabaseCloudUser | null => {
    if (!raw) return null;
    const metaName =
      typeof raw.user_metadata?.full_name === 'string'
        ? raw.user_metadata.full_name.trim()
        : '';
    const email = raw.email ?? '';
    return {
      uid: raw.id,
      email,
      displayName: metaName || email || 'Brigadista ITD',
    };
  };

  void client.auth.getSession().then(({data}) => {
    if (!active) return;
    onChange(mapUser(data.session?.user ?? null));
  });

  const {
    data: {subscription},
  } = client.auth.onAuthStateChange((_event, session) => {
    if (!active) return;
    onChange(mapUser(session?.user ?? null));
  });

  return () => {
    active = false;
    subscription.unsubscribe();
  };
}

export async function signInSupabaseEmail(
  client: SupabaseClient,
  email: string,
  password: string
): Promise<{ok: boolean; message?: string}> {
  const {error} = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) {
    if (error.message.includes('Invalid login credentials')) {
      return {ok: false, message: 'Correo o contraseña incorrectos en Supabase.'};
    }
    if (error.message.includes('Email not confirmed')) {
      return {
        ok: false,
        message: 'Confirma tu correo electrónico antes de iniciar sesión.',
      };
    }
    return {ok: false, message: error.message};
  }
  return {ok: true};
}

export async function signUpSupabaseEmail(
  client: SupabaseClient,
  email: string,
  password: string,
  fullName?: string
): Promise<{ok: boolean; needsConfirmation?: boolean; message?: string}> {
  const {data, error} = await client.auth.signUp({
    email: email.trim(),
    password,
    options: fullName?.trim()
      ? {data: {full_name: fullName.trim()}}
      : undefined,
  });
  if (error) {
    return {ok: false, message: error.message};
  }
  if (!data.session) {
    return {
      ok: true,
      needsConfirmation: true,
      message:
        'Cuenta creada. Revisa tu correo para confirmar la cuenta y luego inicia sesión.',
    };
  }
  return {ok: true};
}

export async function signOutSupabase(client: SupabaseClient): Promise<void> {
  await client.auth.signOut();
}

export function subscribeSupabaseCampusData(
  client: SupabaseClient,
  onUpdate: (
    cloudBuildings: Map<string, CloudBuildingDoc>,
    cloudSpaces: Map<string, CloudSpaceDoc>
  ) => void,
  onError?: (message: string) => void
): () => void {
  let cancelled = false;

  const loadSnapshot = async () => {
    const [bRes, sRes] = await Promise.all([
      client.from('campus_buildings').select('*'),
      client.from('campus_spaces').select('*'),
    ]);

    if (cancelled) return;

    if (bRes.error) {
      onError?.(formatSupabaseError(bRes.error));
      return;
    }
    if (sRes.error) {
      onError?.(formatSupabaseError(sRes.error));
      return;
    }

    const buildingsMap = new Map<string, CloudBuildingDoc>();
    for (const row of (bRes.data ?? []) as SupabaseBuildingRow[]) {
      buildingsMap.set(row.id, rowToCloudBuilding(row));
    }

    const spacesMap = new Map<string, CloudSpaceDoc>();
    for (const row of (sRes.data ?? []) as SupabaseSpaceRow[]) {
      spacesMap.set(row.id, rowToCloudSpace(row));
    }

    onUpdate(buildingsMap, spacesMap);
  };

  void loadSnapshot();

  const channel = client
    .channel('itd-campus-sync')
    .on(
      'postgres_changes',
      {event: '*', schema: 'public', table: 'campus_buildings'},
      () => {
        void loadSnapshot();
      }
    )
    .on(
      'postgres_changes',
      {event: '*', schema: 'public', table: 'campus_spaces'},
      () => {
        void loadSnapshot();
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}

export async function saveSupabaseBuildingWithSpaces(params: {
  client: SupabaseClient;
  building: CampusBuildingEntry;
  uid: string;
  displayName?: string;
  cloudBuildings: Map<string, CloudBuildingDoc>;
  cloudSpaces: Map<string, CloudSpaceDoc>;
}): Promise<void> {
  const {client, building, uid, displayName, cloudBuildings, cloudSpaces} = params;
  const buildingId = sanitizeFirestoreId(building.id, 'itd');
  const existingBuilding = cloudBuildings.get(buildingId);

  const {error: bErr} = await client
    .from('campus_buildings')
    .upsert(buildBuildingRow(building, uid, displayName, existingBuilding), {
      onConflict: 'id',
    });

  if (bErr) {
    throw new Error(formatSupabaseError(bErr));
  }

  const existingSpaces = Array.from(cloudSpaces.values()).filter(
    (s) => s.buildingId === buildingId
  );
  const existingKeys = new Set(existingSpaces.map(normalizeSpaceKey));
  const spaceRows: Record<string, unknown>[] = [];

  for (const sp of building.spaces) {
    const spId = sanitizeFirestoreId(sp.id, 'sp');
    const existingSp = cloudSpaces.get(spId);
    if (existingSp) {
      spaceRows.push(buildSpaceRow(sp, buildingId, uid, displayName, existingSp));
      continue;
    }
    const key = normalizeSpaceKey(sp);
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      spaceRows.push(buildSpaceRow(sp, buildingId, uid, displayName));
    }
  }

  if (spaceRows.length > 0) {
    const {error: sErr} = await client
      .from('campus_spaces')
      .upsert(spaceRows, {onConflict: 'id'});
    if (sErr) {
      throw new Error(formatSupabaseError(sErr));
    }
  }
}

export async function saveSupabaseSurveyPoint(params: {
  client: SupabaseClient;
  building: CampusBuildingEntry;
  newSpace: CampusSpace | null;
  uid: string;
  displayName?: string;
  cloudBuildings: Map<string, CloudBuildingDoc>;
}): Promise<void> {
  const {client, building, newSpace, uid, displayName, cloudBuildings} = params;
  const buildingId = sanitizeFirestoreId(building.id, 'itd');
  const existingBuilding = cloudBuildings.get(buildingId);

  const {error: bErr} = await client
    .from('campus_buildings')
    .upsert(buildBuildingRow(building, uid, displayName, existingBuilding), {
      onConflict: 'id',
    });

  if (bErr) {
    throw new Error(formatSupabaseError(bErr));
  }

  if (newSpace) {
    const {error: sErr} = await client
      .from('campus_spaces')
      .upsert(buildSpaceRow(newSpace, buildingId, uid, displayName), {
        onConflict: 'id',
      });
    if (sErr) {
      throw new Error(formatSupabaseError(sErr));
    }
  }
}

export async function deleteSupabaseSpaceById(
  client: SupabaseClient,
  spaceId: string
): Promise<void> {
  const cleanId = sanitizeFirestoreId(spaceId, 'sp');
  const {error} = await client.from('campus_spaces').delete().eq('id', cleanId);
  if (error) {
    throw new Error(formatSupabaseError(error));
  }
}

export async function syncSupabaseBatch(params: {
  client: SupabaseClient;
  buildings: CampusBuildingEntry[];
  uid: string;
  displayName?: string;
  cloudBuildings: Map<string, CloudBuildingDoc>;
  cloudSpaces: Map<string, CloudSpaceDoc>;
}): Promise<{buildingsSynced: number; spacesSynced: number}> {
  const {client, buildings, uid, displayName, cloudBuildings, cloudSpaces} = params;

  const buildingRows: Record<string, unknown>[] = [];
  const spaceRows: Record<string, unknown>[] = [];
  const existingSpaceKeysByBuilding = new Map<string, Set<string>>();

  for (const sp of cloudSpaces.values()) {
    const set =
      existingSpaceKeysByBuilding.get(sp.buildingId) ?? new Set<string>();
    set.add(normalizeSpaceKey(sp));
    existingSpaceKeysByBuilding.set(sp.buildingId, set);
  }

  for (const b of buildings) {
    const buildingId = sanitizeFirestoreId(b.id, 'itd');
    const existingBuilding = cloudBuildings.get(buildingId);
    buildingRows.push(
      buildBuildingRow(b, uid, displayName, existingBuilding)
    );

    const seenKeys =
      existingSpaceKeysByBuilding.get(buildingId) ?? new Set<string>();
    existingSpaceKeysByBuilding.set(buildingId, seenKeys);

    for (const sp of b.spaces) {
      const key = normalizeSpaceKey(sp);
      const spId = sanitizeFirestoreId(sp.id, 'sp');
      if (cloudSpaces.has(spId) || seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);
      spaceRows.push(buildSpaceRow(sp, buildingId, uid, displayName));
    }
  }

  for (let i = 0; i < buildingRows.length; i += 200) {
    const {error} = await client
      .from('campus_buildings')
      .upsert(buildingRows.slice(i, i + 200), {onConflict: 'id'});
    if (error) {
      throw new Error(formatSupabaseError(error));
    }
  }

  for (let i = 0; i < spaceRows.length; i += 200) {
    const {error} = await client
      .from('campus_spaces')
      .upsert(spaceRows.slice(i, i + 200), {onConflict: 'id'});
    if (error) {
      throw new Error(formatSupabaseError(error));
    }
  }

  return {
    buildingsSynced: buildingRows.length,
    spacesSynced: spaceRows.length,
  };
}
