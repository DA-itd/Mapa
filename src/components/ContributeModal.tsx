import {useEffect, useRef, useState} from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileUp,
  LocateFixed,
  LogOut,
  Plus,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BuildingCategory,
  CampusBuildingEntry,
  CampusSpace,
  SpaceKind,
} from '../types/campus';
import {
  buildDirectoryCsvExport,
  buildDirectoryExportJson,
  mergeBuildingCollections,
  parseImportedDirectoryFile,
} from '../utils/campusStorage';

export type ContributeModalTab = 'editor' | 'export';

interface ContributeModalProps {
  isOpen: boolean;
  onClose: () => void;
  buildings: CampusBuildingEntry[];
  editingBuildingId: string | null;
  pickedCoords: {lat: number; lng: number} | null;
  onClearPickedCoords: () => void;
  onRequestMapPickForBuilding: (draft: CampusBuildingEntry) => void;
  onSaveBuildings: (updated: CampusBuildingEntry[]) => void;
  onResetToRepo: () => void;
  hasLocalChanges: boolean;
  initialDraft?: CampusBuildingEntry | null;
  cloudProvider?: 'supabase' | 'firebase';
  cloudUser?: {uid: string; displayName: string} | null;
  cloudSyncing?: boolean;
  cloudError?: string | null;
  onSignInGoogle?: () => Promise<void>;
  onSignInSupabase?: (
    email: string,
    password: string
  ) => Promise<{ok: boolean; message?: string}>;
  onSignUpSupabase?: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<{ok: boolean; needsConfirmation?: boolean; message?: string}>;
  onSignOutGoogle?: () => Promise<void>;
  onCloudSaveBuilding?: (building: CampusBuildingEntry) => Promise<boolean | void>;
  onCloudSyncBatch?: (
    buildingsToSync: CampusBuildingEntry[],
    uploaderLabel?: string
  ) => Promise<{buildingsSynced: number; spacesSynced: number; ok?: boolean}>;
}

const CATEGORIES: BuildingCategory[] = [
  'Académico',
  'Laboratorios',
  'Administrativo',
  'Biblioteca e Información',
  'Deporte y Cultura',
  'Servicios Estudiantiles',
];

const SPACE_KINDS: SpaceKind[] = [
  'Aula',
  'Laboratorio',
  'Oficina',
  'Servicio',
  'Auditorio',
];

function createEmptyBuilding(): CampusBuildingEntry {
  return {
    id: `itd-nuevo-${Date.now().toString(36)}`,
    code: 'NUEVO',
    name: '',
    category: 'Académico',
    description: '',
    matchKeywords: [],
    customLatLng: null,
    accessibilityNotes: '',
    updatedBy: '',
    updatedAt: new Date().toISOString().slice(0, 10),
    spaces: [],
  };
}

export function ContributeModal({
  isOpen,
  onClose,
  buildings,
  editingBuildingId,
  pickedCoords,
  onClearPickedCoords,
  onRequestMapPickForBuilding,
  onSaveBuildings,
  onResetToRepo,
  hasLocalChanges,
  initialDraft,
  cloudProvider = 'firebase',
  cloudUser,
  cloudSyncing = false,
  cloudError = null,
  onSignInGoogle,
  onSignInSupabase,
  onSignUpSupabase,
  onSignOutGoogle,
  onCloudSaveBuilding,
  onCloudSyncBatch,
}: ContributeModalProps) {
  const [tab, setTab] = useState<ContributeModalTab>('editor');
  const [selectedId, setSelectedId] = useState<string>('__new__');
  const [draft, setDraft] = useState<CampusBuildingEntry>(createEmptyBuilding);
  const [copied, setCopied] = useState(false);
  const [domainCopied, setDomainCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState<{
    kind: 'success' | 'warn';
    text: string;
  } | null>(null);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [coordPasteInput, setCoordPasteInput] = useState('');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showAuthForm, setShowAuthForm] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [mergeStatus, setMergeStatus] = useState<{
    summary: string;
    errors: string[];
  } | null>(null);
  const batchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (initialDraft) {
      setTab('editor');
      setSelectedId(
        buildings.some((b) => b.id === initialDraft.id)
          ? initialDraft.id
          : '__new__'
      );
      setDraft({
        ...initialDraft,
        customLatLng: pickedCoords ?? initialDraft.customLatLng ?? null,
      });
      return;
    }

    if (editingBuildingId) {
      setTab('editor');
      const existing = buildings.find((b) => b.id === editingBuildingId);
      if (existing) {
        setSelectedId(existing.id);
        setDraft({
          ...existing,
          spaces: existing.spaces.map((s) => ({...s})),
          customLatLng: pickedCoords ?? existing.customLatLng ?? null,
        });
        return;
      }
    }

    if (buildings.length > 0 && selectedId === '__new__' && !pickedCoords) {
      const first = buildings[0];
      setSelectedId(first.id);
      setDraft({
        ...first,
        spaces: first.spaces.map((s) => ({...s})),
      });
    }
  }, [isOpen, editingBuildingId, buildings, pickedCoords, initialDraft]);

  useEffect(() => {
    if (pickedCoords) {
      setDraft((prev) => ({
        ...prev,
        customLatLng: pickedCoords,
      }));
    }
  }, [pickedCoords]);

  useEffect(() => {
    if (draft.customLatLng) {
      setLatInput(String(draft.customLatLng.lat));
      setLngInput(String(draft.customLatLng.lng));
    } else {
      setLatInput('');
      setLngInput('');
    }
  }, [draft.customLatLng]);

  if (!isOpen) return null;

  const applyManualLatLng = (nextLatStr: string, nextLngStr: string) => {
    setLatInput(nextLatStr);
    setLngInput(nextLngStr);
    const lat = Number.parseFloat(nextLatStr.trim());
    const lng = Number.parseFloat(nextLngStr.trim());
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      setDraft((prev) => ({
        ...prev,
        customLatLng: {
          lat: Number(lat.toFixed(7)),
          lng: Number(lng.toFixed(7)),
        },
      }));
    }
  };

  const handlePasteCoords = (raw: string) => {
    setCoordPasteInput(raw);
    const match = raw.match(/(-?\d{1,3}\.\d+)\s*[,;\s]+\s*(-?\d{1,3}\.\d+)/);
    if (!match) return;
    const lat = Number.parseFloat(match[1]);
    const lng = Number.parseFloat(match[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      const coords = {
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
      };
      setLatInput(String(coords.lat));
      setLngInput(String(coords.lng));
      setDraft((prev) => ({...prev, customLatLng: coords}));
      setGpsError(null);
    }
  };

  const handleCaptureCurrentGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Tu navegador no soporta geolocalización GPS.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(7)),
          lng: Number(pos.coords.longitude.toFixed(7)),
        };
        setDraft((prev) => ({...prev, customLatLng: coords}));
      },
      (err) => {
        setGpsLoading(false);
        setGpsError(
          err.code === 1
            ? 'Permiso GPS denegado. Puedes escribir las coordenadas o marcar en el mapa.'
            : 'No se pudo obtener señal GPS. Escribe las coordenadas o marca en el mapa.'
        );
      },
      {enableHighAccuracy: true, maximumAge: 0, timeout: 12000}
    );
  };

  const handleSelectExisting = (id: string) => {
    setSelectedId(id);
    onClearPickedCoords();
    if (id === '__new__') {
      setDraft(createEmptyBuilding());
      return;
    }
    const found = buildings.find((b) => b.id === id);
    if (found) {
      setDraft({
        ...found,
        spaces: found.spaces.map((s) => ({...s})),
      });
    }
  };

  const handleAddSpace = () => {
    const newSpace: CampusSpace = {
      id: `sp-${Date.now().toString(36)}`,
      code: '',
      name: '',
      kind: 'Aula',
      floor: 'Planta Baja',
      schedule: '',
      notes: '',
    };
    setDraft((prev) => ({
      ...prev,
      spaces: [...prev.spaces, newSpace],
    }));
  };

  const handleUpdateSpace = (
    idx: number,
    patch: Partial<CampusSpace>
  ) => {
    setDraft((prev) => ({
      ...prev,
      spaces: prev.spaces.map((sp, i) => (i === idx ? {...sp, ...patch} : sp)),
    }));
  };

  const handleRemoveSpace = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      spaces: prev.spaces.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async () => {
    if (!draft.name.trim()) return;
    const cleanCode = draft.code.trim() || 'ITD';
    const cleanName = draft.name.trim();
    const cleaned: CampusBuildingEntry = {
      ...draft,
      id:
        selectedId === '__new__'
          ? `itd-${cleanName
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '') || Date.now().toString(36)}`
          : draft.id,
      code: cleanCode,
      name: cleanName,
      description:
        draft.description.trim() ||
        'Área del campus actualizada por la comunidad estudiantil.',
      matchKeywords:
        draft.matchKeywords.length > 0
          ? draft.matchKeywords
          : [cleanName.toLowerCase(), cleanCode.toLowerCase()],
      updatedAt: new Date().toISOString().slice(0, 10),
      spaces: draft.spaces.filter((s) => s.name.trim().length > 0),
    };

    const exists = buildings.some((b) => b.id === cleaned.id);
    const updatedList = exists
      ? buildings.map((b) => (b.id === cleaned.id ? cleaned : b))
      : [...buildings, cleaned];

    onSaveBuildings(updatedList);
    setSelectedId(cleaned.id);
    setDraft(cleaned);
    onClearPickedCoords();

    if (cloudUser && onCloudSaveBuilding) {
      const ok = await onCloudSaveBuilding(cleaned);
      setSavedNotice(
        ok !== false
          ? {
              kind: 'success',
              text:
                cloudProvider === 'supabase'
                  ? 'Guardado y sincronizado en Supabase. Ya es visible para todos en el mapa.'
                  : 'Guardado y sincronizado en la nube. Ya es visible para todos en el mapa.',
            }
          : {
              kind: 'warn',
              text: 'Guardado localmente, pero falló la sincronización con la nube. Revisa tu conexión o sesión.',
            }
      );
    } else {
      setSavedNotice({
        kind: 'warn',
        text:
          cloudProvider === 'supabase'
            ? 'Guardado solo en este navegador. Conecta Supabase arriba ("Conectar Supabase") para que aparezca a todos.'
            : 'Guardado solo en este navegador. Conecta tu cuenta en la nube arriba para que aparezca a todos en la web y en Vercel.',
      });
    }
    setTimeout(() => setSavedNotice(null), 5000);
  };

  const exportJson = buildDirectoryExportJson(buildings);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([exportJson], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'campus-directory.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = () => {
    const csv = buildDirectoryCsvExport(buildings);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `directorio-itd-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBatchFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    const parsedLists: CampusBuildingEntry[][] = [];
    const errors: string[] = [];
    let successCount = 0;

    const contents = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        text: await file.text(),
      }))
    );

    for (const item of contents) {
      try {
        const list = parseImportedDirectoryFile(item.name, item.text);
        if (list.length > 0) {
          parsedLists.push(list);
          successCount += 1;
        } else {
          errors.push(`${item.name}: sin registros válidos.`);
        }
      } catch (err) {
        errors.push(
          err instanceof Error ? err.message : `Error al leer ${item.name}`
        );
      }
    }

    if (parsedLists.length > 0) {
      const result = mergeBuildingCollections(buildings, parsedLists);
      onSaveBuildings(result.merged);
      if (cloudUser && onCloudSyncBatch) {
        const synced = await onCloudSyncBatch(result.merged);
        setMergeStatus({
          summary: `${successCount} ${successCount === 1 ? 'archivo unificado' : 'archivos unificados'} y subidos a la nube · +${result.addedBuildings} edificios · +${result.addedSpaces} aulas/áreas (${synced.spacesSynced} nuevas en nube).`,
          errors,
        });
      } else {
        setMergeStatus({
          summary: `${successCount} ${successCount === 1 ? 'archivo unificado' : 'archivos unificados'} · +${result.addedBuildings} edificios · +${result.addedSpaces} aulas/áreas · ${result.updatedCoords} coordenadas GPS actualizadas.`,
          errors,
        });
      }
    } else {
      setMergeStatus({
        summary: 'No se pudieron importar registros de los archivos seleccionados.',
        errors,
      });
    }

    if (batchInputRef.current) {
      batchInputRef.current.value = '';
    }
  };

  const handleUploadAllToCloud = async () => {
    if (!cloudUser || !onCloudSyncBatch) return;
    const synced = await onCloudSyncBatch(buildings);
    setMergeStatus({
      summary: `Sincronización completa: ${synced.buildingsSynced} edificios y ${synced.spacesSynced} aulas/áreas nuevas guardadas en la nube.`,
      errors: [],
    });
  };

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Contribuciones del Campus ITD
            </h2>
            <p className="text-xs text-slate-500">
              Actualiza edificios, oficinas, aulas y laboratorios del directorio
              del campus.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sub-navigation tabs + Cloud Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('editor')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                tab === 'editor'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              1. Editar Edificio y Áreas
            </button>
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                tab === 'export'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              2. Unificar y Exportar
            </button>
          </div>

          <div className="flex items-center gap-2">
            {cloudUser ? (
              <>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
                  <Cloud className="h-3.5 w-3.5 text-emerald-700" />
                  {cloudSyncing
                    ? 'Sincronizando...'
                    : `${cloudProvider === 'supabase' ? 'Supabase · ' : ''}${cloudUser.displayName}`}
                </span>
                {onSignOutGoogle && (
                  <button
                    type="button"
                    onClick={onSignOutGoogle}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  >
                    <LogOut className="h-3 w-3" />
                    Salir
                  </button>
                )}
              </>
            ) : cloudProvider === 'supabase' ? (
              <button
                type="button"
                onClick={() => {
                  setShowAuthForm((v) => !v);
                  setAuthFeedback(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6F1D3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#58162d] whitespace-nowrap"
              >
                <CloudOff className="h-3.5 w-3.5" />
                {showAuthForm ? 'Ocultar acceso' : 'Conectar Supabase'}
              </button>
            ) : (
              onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  title={cloudError ?? undefined}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6F1D3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#58162d] whitespace-nowrap"
                >
                  <CloudOff className="h-3.5 w-3.5" />
                  Conectar Google (Nube)
                </button>
              )
            )}
          </div>
        </div>

        {cloudProvider === 'supabase' && !cloudUser && showAuthForm && (
          <div className="border-b border-slate-200 bg-slate-50/80 px-6 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Correo brigadista (ej. brigada@itdurango.edu.mx)"
                className="min-w-[190px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-[#6F1D3A] focus:outline-none"
              />
              <input
                type="password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Contraseña"
                className="min-w-[130px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-[#6F1D3A] focus:outline-none"
              />
              <button
                type="button"
                disabled={authSubmitting || !authEmail.trim() || !authPassword}
                onClick={async () => {
                  if (!onSignInSupabase) return;
                  setAuthSubmitting(true);
                  setAuthFeedback(null);
                  const res = await onSignInSupabase(authEmail, authPassword);
                  setAuthSubmitting(false);
                  if (res.ok) {
                    setShowAuthForm(false);
                    setAuthPassword('');
                  } else if (res.message) {
                    setAuthFeedback(res.message);
                  }
                }}
                className="rounded-lg bg-[#6F1D3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#58162d] disabled:opacity-50"
              >
                {authSubmitting ? 'Entrando...' : 'Entrar'}
              </button>
              <button
                type="button"
                disabled={authSubmitting || !authEmail.trim() || authPassword.length < 6}
                onClick={async () => {
                  if (!onSignUpSupabase) return;
                  setAuthSubmitting(true);
                  setAuthFeedback(null);
                  const res = await onSignUpSupabase(authEmail, authPassword);
                  setAuthSubmitting(false);
                  if (res.ok && !res.needsConfirmation) {
                    setShowAuthForm(false);
                    setAuthPassword('');
                  } else if (res.message) {
                    setAuthFeedback(res.message);
                  }
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                Crear cuenta
              </button>
            </div>
            {authFeedback && (
              <p className="mt-1.5 text-[11px] font-medium text-amber-900">
                {authFeedback}
              </p>
            )}
          </div>
        )}

        {cloudError && (
          <div className="border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs text-amber-950">
            <p className="font-medium">{cloudError}</p>
            {(cloudError.includes('Authorized domains') ||
              cloudError.includes('no está autorizado')) &&
              typeof window !== 'undefined' && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-950">
                    {window.location.hostname}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          window.location.hostname
                        );
                        setDomainCopied(true);
                        setTimeout(() => setDomainCopied(false), 2000);
                      } catch {
                        // Clipboard fallback ignored
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                  >
                    {domainCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copiar dominio
                      </>
                    )}
                  </button>
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-[#6F1D3A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#58162d]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Autorizar en Firebase Auth
                  </a>
                  <span className="w-full text-[11px] text-amber-900">
                    Tip: mientras autorizas el dominio en Firebase, puedes seguir
                    fijando todos tus puntos con <strong>Guardar cambios</strong>{' '}
                    y exportarlos en <strong>2. Unificar y Exportar</strong>.
                  </span>
                </div>
              )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {tab === 'editor' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-[240px] flex-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Seleccionar edificio a editar o crear uno nuevo
                  </label>
                  <select
                    value={selectedId}
                    onChange={(e) => handleSelectExisting(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#6F1D3A] focus:bg-white focus:outline-none"
                  >
                    <option value="__new__">+ Crear nuevo edificio o área</option>
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {hasLocalChanges && (
                  <button
                    type="button"
                    onClick={onResetToRepo}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restablecer catálogo base
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Clave
                  </label>
                  <input
                    type="text"
                    value={draft.code}
                    onChange={(e) =>
                      setDraft((p) => ({...p, code: e.target.value}))
                    }
                    placeholder="Ej. CC, A, ING"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6F1D3A] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Nombre del edificio o área
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) =>
                      setDraft((p) => ({...p, name: e.target.value}))
                    }
                    placeholder="Ej. Edificio de Sistemas y Computación"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6F1D3A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Categoría
                  </label>
                  <select
                    value={draft.category}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        category: e.target.value as BuildingCategory,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#6F1D3A] focus:outline-none"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Descripción breve
                </label>
                <textarea
                  rows={2}
                  value={draft.description}
                  onChange={(e) =>
                    setDraft((p) => ({...p, description: e.target.value}))
                  }
                  placeholder="Describe qué departamentos, laboratorios o servicios aloja este edificio..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6F1D3A] focus:outline-none"
                />
              </div>

              {/* Coordinates Picker (Map Click, Manual Lat/Lng, or Live GPS) */}
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Ubicación exacta (Mapa o Coordenadas GPS)
                    </div>
                    <div className="font-mono-tabular mt-0.5 text-xs text-slate-600">
                      {draft.customLatLng
                        ? `Pin fijado: ${draft.customLatLng.lat.toFixed(6)}, ${draft.customLatLng.lng.toFixed(6)}`
                        : 'Sin coordenadas aún — marca en el mapa, usa tu GPS o escríbelas abajo'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {draft.customLatLng && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearPickedCoords();
                          setCoordPasteInput('');
                          setDraft((p) => ({...p, customLatLng: null}));
                        }}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Quitar pin
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCaptureCurrentGps}
                      disabled={gpsLoading}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <LocateFixed className="h-3.5 w-3.5 text-[#6F1D3A]" />
                      {gpsLoading ? 'Obteniendo GPS...' : 'Usar mi GPS'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestMapPickForBuilding(draft)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      Fijar pin en el mapa
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-2.5 sm:grid-cols-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600">
                      Latitud
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={latInput}
                      onChange={(e) => applyManualLatLng(e.target.value, lngInput)}
                      placeholder="24.032200"
                      className="font-mono-tabular mt-0.5 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#6F1D3A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-600">
                      Longitud
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={lngInput}
                      onChange={(e) => applyManualLatLng(latInput, e.target.value)}
                      placeholder="-104.647200"
                      className="font-mono-tabular mt-0.5 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#6F1D3A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-600">
                      Pegar par (Lat, Lng)
                    </label>
                    <input
                      type="text"
                      value={coordPasteInput}
                      onChange={(e) => handlePasteCoords(e.target.value)}
                      placeholder="24.0322, -104.6472"
                      className="font-mono-tabular mt-0.5 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#6F1D3A] focus:outline-none"
                    />
                  </div>
                </div>

                {gpsError && (
                  <p className="text-xs font-medium text-amber-800">{gpsError}</p>
                )}
              </div>

              {/* Spaces (Oficinas, Aulas, Labs) */}
              <div className="border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Oficinas, Aulas y Laboratorios interiores
                    </h3>
                    <p className="text-xs text-slate-500">
                      Agrega salones, laboratorios, jefaturas o módulos de
                      atención dentro de este edificio.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSpace}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar área
                  </button>
                </div>

                <div className="mt-3 space-y-2.5">
                  {draft.spaces.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 py-4 text-center text-xs text-slate-500">
                      No hay áreas interiores agregadas todavía. Haz clic en
                      "Agregar área".
                    </p>
                  ) : (
                    draft.spaces.map((sp, idx) => (
                      <div
                        key={sp.id}
                        className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-12"
                      >
                        <input
                          type="text"
                          value={sp.code}
                          onChange={(e) =>
                            handleUpdateSpace(idx, {code: e.target.value})
                          }
                          placeholder="Código (A-101)"
                          className="font-mono-tabular rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                        />
                        <input
                          type="text"
                          value={sp.name}
                          onChange={(e) =>
                            handleUpdateSpace(idx, {name: e.target.value})
                          }
                          placeholder="Nombre del aula, lab u oficina"
                          className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                        />
                        <select
                          value={sp.kind}
                          onChange={(e) =>
                            handleUpdateSpace(idx, {
                              kind: e.target.value as SpaceKind,
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-1.5 text-xs sm:col-span-2"
                        >
                          {SPACE_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={sp.floor}
                          onChange={(e) =>
                            handleUpdateSpace(idx, {floor: e.target.value})
                          }
                          placeholder="Piso (Planta Baja)"
                          className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                        />
                        <div className="flex items-center gap-1 sm:col-span-2">
                          <input
                            type="text"
                            value={sp.schedule ?? ''}
                            onChange={(e) =>
                              handleUpdateSpace(idx, {schedule: e.target.value})
                            }
                            placeholder="Horario"
                            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveSpace(idx)}
                            title="Eliminar área"
                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {savedNotice && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    savedNotice.kind === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  {savedNotice.text}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setTab('export')}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Ir a exportar datos
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={!draft.name.trim()}
                  className="rounded-lg bg-[#6F1D3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#58162d] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Guardar cambios en el mapa
                </button>
              </div>
            </div>
          )}

          {tab === 'export' && (
            <div className="space-y-4">
              {/* Multi-file Batch Merger */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-[220px] flex-1">
                    <h3 className="text-xs font-bold text-slate-900">
                      Unificar archivos recibidos (.json / .csv)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Selecciona todos los archivos de brigadistas al mismo
                      tiempo para combinarlos sin duplicados y actualizar el mapa.
                    </p>
                  </div>
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0">
                    <FileUp className="h-3.5 w-3.5" />
                    Seleccionar múltiples CSV / JSON
                    <input
                      ref={batchInputRef}
                      type="file"
                      multiple
                      accept=".json,.csv,application/json,text/csv"
                      onChange={handleImportBatchFiles}
                      className="sr-only"
                    />
                  </label>
                </div>

                {mergeStatus && (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                    <p className="font-semibold">{mergeStatus.summary}</p>
                    {mergeStatus.errors.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 text-[11px] text-amber-800">
                        {mergeStatus.errors.map((errMsg, idx) => (
                          <li key={idx}>{errMsg}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <p className="text-xs leading-relaxed text-slate-600">
                Descarga un solo archivo maestro consolidado con coordenadas GPS,
                edificios, aulas, laboratorios y oficinas para abrirlo en Excel
                o respaldarlo.
              </p>

              <div className="flex flex-wrap gap-2">
                {cloudUser && onCloudSyncBatch && (
                  <button
                    type="button"
                    onClick={handleUploadAllToCloud}
                    disabled={cloudSyncing}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    {cloudSyncing ? 'Subiendo...' : 'Subir catálogo a la nube'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Descargar CSV maestro (Excel)
                </button>

                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#6F1D3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#58162d] whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar JSON maestro
                </button>

                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? 'JSON copiado' : 'Copiar JSON'}
                </button>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
                  <span className="font-mono">campus-directory.json</span>
                  <span className="tabular-nums">
                    {buildings.length} edificios
                  </span>
                </div>
                <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                  {exportJson}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
