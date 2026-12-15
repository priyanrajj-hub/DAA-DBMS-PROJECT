-- AllocIQ Career Platform — Phase 2 Migration: Student Profile, AI Consent & Versioned Private Resumes

begin;

-- 1. Extended student profile fields (separate from auth/role `profiles` table)
create table if not exists public.student_profiles (
  user_id             uuid primary key references public.profiles (id) on delete cascade,
  branch              text not null default '' check (length(branch) <= 40),
  degree              text not null default '' check (length(degree) <= 80),
  grad_year           integer check (grad_year is null or grad_year between 2000 and 2040),
  cgpa                numeric(4,2) check (cgpa is null or cgpa between 0 and 10),
  bio                 text not null default '' check (length(bio) <= 800),
  location            text not null default '' check (length(location) <= 80),
  linkedin_url        text not null default '' check (linkedin_url = '' or linkedin_url ~* '^https://(www\.)?linkedin\.com/'),
  open_to_hr_contact  boolean not null default false,
  updated_at          timestamptz not null default now()
);

-- 2. Education history
create table if not exists public.student_educations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  institution     text not null check (length(institution) between 1 and 140),
  degree          text not null check (length(degree) between 1 and 100),
  field_of_study  text not null default '' check (length(field_of_study) <= 100),
  start_year      integer check (start_year is null or start_year between 1990 and 2040),
  end_year        integer check (end_year is null or end_year between 1990 and 2045),
  grade           text not null default '' check (length(grade) <= 40),
  highlights      text not null default '' check (length(highlights) <= 400),
  created_at      timestamptz not null default now()
);
create index if not exists idx_student_educations_user on public.student_educations (user_id, created_at desc);

-- 3. Skills
create table if not exists public.student_skills (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  skill_name   text not null check (length(skill_name) between 1 and 60),
  proficiency  text not null default 'intermediate' check (proficiency in ('beginner', 'intermediate', 'advanced')),
  source       text not null default 'manual' check (source in ('manual', 'resume')),
  created_at   timestamptz not null default now(),
  unique (user_id, skill_name)
);
create index if not exists idx_student_skills_user on public.student_skills (user_id);

-- 4. Projects
create table if not exists public.student_projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  title        text not null check (length(title) between 1 and 120),
  description  text not null default '' check (length(description) <= 1000),
  tech_stack   text[] not null default '{}',
  repo_url     text not null default '' check (repo_url = '' or repo_url ~* '^https://'),
  live_url     text not null default '' check (live_url = '' or live_url ~* '^https://'),
  created_at   timestamptz not null default now()
);
create index if not exists idx_student_projects_user on public.student_projects (user_id, created_at desc);

-- 5. Certificates
create table if not exists public.student_certificates (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  title           text not null check (length(title) between 1 and 140),
  issuer          text not null check (length(issuer) between 1 and 120),
  issued_date     date,
  credential_url  text not null default '' check (credential_url = '' or credential_url ~* '^https://'),
  created_at      timestamptz not null default now()
);
create index if not exists idx_student_certificates_user on public.student_certificates (user_id, created_at desc);

-- 6. Private versioned resumes (object stored in private `resumes` bucket at `{user_id}/{uuid}.{ext}`)
create table if not exists public.resumes (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references public.profiles (id) on delete cascade,
  version                  integer not null check (version >= 1),
  storage_path             text not null unique,
  file_name                text not null check (length(file_name) between 1 and 180),
  mime_type                text not null,
  size_bytes               integer not null check (size_bytes between 1 and 2097152),
  sha256                   text not null check (length(sha256) = 64),
  extracted_text_redacted  text not null default '',
  is_active                boolean not null default false,
  created_at               timestamptz not null default now(),
  unique (user_id, version)
);
create index if not exists idx_resumes_user_version on public.resumes (user_id, version desc);

-- 7. Minimal non-PII deletion receipt log (server/admin only)
create table if not exists public.data_deletion_log (
  id            bigint generated always as identity primary key,
  deleted_role  text not null default 'student',
  deleted_at    timestamptz not null default now()
);

-- Updated-at trigger helper
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_student_profiles_updated_at on public.student_profiles;
create trigger trg_student_profiles_updated_at
  before insert or update on public.student_profiles
  for each row execute function public.touch_updated_at();

-- Enable RLS & strictly scope every table to owner (Phase 6 adds opt-in HR read policy on applications)
alter table public.student_profiles enable row level security;
alter table public.student_educations enable row level security;
alter table public.student_skills enable row level security;
alter table public.student_projects enable row level security;
alter table public.student_certificates enable row level security;
alter table public.resumes enable row level security;
alter table public.data_deletion_log enable row level security;

revoke all on public.student_profiles, public.student_educations, public.student_skills,
  public.student_projects, public.student_certificates, public.resumes, public.data_deletion_log
  from anon, authenticated;

grant select, insert, update, delete on public.student_profiles, public.student_educations,
  public.student_skills, public.student_projects, public.student_certificates, public.resumes
  to authenticated;

grant select on public.data_deletion_log to authenticated;

drop policy if exists sp_owner_all on public.student_profiles;
create policy sp_owner_all on public.student_profiles
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists se_owner_all on public.student_educations;
create policy se_owner_all on public.student_educations
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists ss_owner_all on public.student_skills;
create policy ss_owner_all on public.student_skills
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists sprj_owner_all on public.student_projects;
create policy sprj_owner_all on public.student_projects
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists scert_owner_all on public.student_certificates;
create policy scert_owner_all on public.student_certificates
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists resumes_owner_all on public.resumes;
create policy resumes_owner_all on public.resumes
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists ddl_admin_read on public.data_deletion_log;
create policy ddl_admin_read on public.data_deletion_log
  for select to authenticated
  using (public.is_admin());

commit;
