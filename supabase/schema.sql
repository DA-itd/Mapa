-- Esquema PostgreSQL para Mapa Campus ITD en Supabase
-- Copia y ejecuta este script una sola vez en Supabase -> SQL Editor -> Run.

create table if not exists public.campus_buildings (
  id text primary key,
  code text not null,
  name text not null,
  category text not null default 'Académico',
  description text not null default '',
  match_keywords text[] not null default '{}',
  place_id text,
  custom_lat double precision,
  custom_lng double precision,
  accessibility_notes text,
  updated_by text,
  created_by_uid uuid,
  updated_by_uid uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.campus_spaces (
  id text primary key,
  building_id text not null references public.campus_buildings(id) on delete cascade,
  code text not null default 'S/N',
  name text not null,
  kind text not null default 'Aula',
  floor text not null default 'Planta Baja',
  schedule text,
  notes text,
  created_by_name text,
  created_by_uid uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_campus_spaces_building_id
  on public.campus_spaces (building_id);

alter table public.campus_buildings enable row level security;
alter table public.campus_spaces enable row level security;

-- Lectura pública para estudiantes y visitantes del campus ITD
drop policy if exists "campus_buildings_public_read" on public.campus_buildings;
create policy "campus_buildings_public_read"
  on public.campus_buildings
  for select
  to anon, authenticated
  using (true);

drop policy if exists "campus_spaces_public_read" on public.campus_spaces;
create policy "campus_spaces_public_read"
  on public.campus_spaces
  for select
  to anon, authenticated
  using (true);

-- Escritura protegida para brigadistas y editores autenticados en Supabase Auth
drop policy if exists "campus_buildings_auth_insert" on public.campus_buildings;
create policy "campus_buildings_auth_insert"
  on public.campus_buildings
  for insert
  to authenticated
  with check (auth.uid() is not null);

drop policy if exists "campus_buildings_auth_update" on public.campus_buildings;
create policy "campus_buildings_auth_update"
  on public.campus_buildings
  for update
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "campus_spaces_auth_insert" on public.campus_spaces;
create policy "campus_spaces_auth_insert"
  on public.campus_spaces
  for insert
  to authenticated
  with check (auth.uid() is not null);

drop policy if exists "campus_spaces_auth_update" on public.campus_spaces;
create policy "campus_spaces_auth_update"
  on public.campus_spaces
  for update
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "campus_spaces_auth_delete" on public.campus_spaces;
create policy "campus_spaces_auth_delete"
  on public.campus_spaces
  for delete
  to authenticated
  using (created_by_uid is null or created_by_uid = auth.uid());

-- Habilitar sincronización en tiempo real (Realtime)
do $$
begin
  alter publication supabase_realtime add table public.campus_buildings;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.campus_spaces;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
