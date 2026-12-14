-- AllocIQ Career Platform — Phase 3 Migration: Persisted ATS Analyses & Score History

begin;

create table if not exists public.ats_analyses (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references public.profiles (id) on delete cascade,
  resume_id             uuid references public.resumes (id) on delete set null,
  file_name             text not null default '',
  target_role           text not null check (length(target_role) between 1 and 80),
  jd_hash               text not null default '',
  jd_provided           boolean not null default false,
  total_score           integer not null check (total_score between 0 and 100),
  format_score          integer not null check (format_score between 0 and 100),
  keywords_score        integer not null check (keywords_score between 0 and 100),
  impact_score          integer not null check (impact_score between 0 and 100),
  role_match_score      integer check (role_match_score is null or role_match_score between 0 and 100),
  evidence_json         jsonb not null default '{}'::jsonb,
  matched_skills        text[] not null default '{}',
  missing_skills        text[] not null default '{}',
  jobs_analyzed         integer not null default 0,
  ai_used               boolean not null default false,
  created_at            timestamptz not null default now()
);
create index if not exists idx_ats_analyses_user_created on public.ats_analyses (user_id, created_at desc);

alter table public.ats_analyses enable row level security;
revoke all on public.ats_analyses from anon, authenticated;
grant select, insert, delete on public.ats_analyses to authenticated;

drop policy if exists ats_owner_select on public.ats_analyses;
create policy ats_owner_select on public.ats_analyses
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists ats_owner_insert on public.ats_analyses;
create policy ats_owner_insert on public.ats_analyses
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists ats_owner_delete on public.ats_analyses;
create policy ats_owner_delete on public.ats_analyses
  for delete to authenticated
  using (user_id = auth.uid());

commit;
