-- AllocIQ Career Platform — Phase 4 Migration: Shared API Cache, Skill Gap Roadmaps & Progress Tracking

begin;

-- 1. Serverless-safe external API response cache (Remotive / ESCO / Adzuna)
-- Shared read/write strictly through FastAPI service_role so TTL (e.g. 6h for Remotive) persists across cold starts.
create table if not exists public.external_api_cache (
  cache_key    text primary key check (length(cache_key) between 1 and 200),
  source       text not null check (length(source) between 1 and 40),
  payload_json jsonb not null,
  attribution  text not null default '',
  fetched_at   timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index if not exists idx_ext_cache_expires on public.external_api_cache (expires_at);

-- 2. Saved skill gap snapshots & weekly learning roadmaps
create table if not exists public.skill_roadmaps (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  target_role   text not null check (length(target_role) between 1 and 80),
  sample_size   integer not null default 0,
  sources_json  jsonb not null default '[]'::jsonb,
  gaps_json     jsonb not null default '[]'::jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists idx_skill_roadmaps_user on public.skill_roadmaps (user_id, created_at desc);

-- 3. Individual trackable weekly roadmap tasks
create table if not exists public.roadmap_tasks (
  id                 uuid primary key default gen_random_uuid(),
  roadmap_id         uuid not null references public.skill_roadmaps (id) on delete cascade,
  user_id            uuid not null references public.profiles (id) on delete cascade,
  week_no            integer not null check (week_no between 1 and 12),
  skill              text not null check (length(skill) between 1 and 60),
  title              text not null check (length(title) between 1 and 180),
  resource_url       text not null check (resource_url ~* '^https://'),
  resource_provider  text not null default '',
  is_free            boolean not null default true,
  link_verified_at   date,
  status             text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  completed_at       timestamptz,
  created_at         timestamptz not null default now()
);
create index if not exists idx_roadmap_tasks_user on public.roadmap_tasks (roadmap_id, week_no, skill);

alter table public.external_api_cache enable row level security;
alter table public.skill_roadmaps enable row level security;
alter table public.roadmap_tasks enable row level security;

revoke all on public.external_api_cache from anon, authenticated;
revoke all on public.skill_roadmaps, public.roadmap_tasks from anon, authenticated;
grant select, insert, update, delete on public.skill_roadmaps, public.roadmap_tasks to authenticated;

drop policy if exists roadmaps_owner_all on public.skill_roadmaps;
create policy roadmaps_owner_all on public.skill_roadmaps
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists roadmap_tasks_owner_all on public.roadmap_tasks;
create policy roadmap_tasks_owner_all on public.roadmap_tasks
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

commit;
