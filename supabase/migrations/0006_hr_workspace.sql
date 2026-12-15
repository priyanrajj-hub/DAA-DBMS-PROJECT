-- AllocIQ Career Platform — Phase 6 Migration: HR Workspace, Opt-In Applications & Private Notes

begin;

create table if not exists public.job_postings (
  id               uuid primary key default gen_random_uuid(),
  hr_user_id       uuid not null references public.profiles (id) on delete cascade,
  company_name     text not null check (length(company_name) between 1 and 120),
  title            text not null check (length(title) between 2 and 140),
  description      text not null check (length(description) between 10 and 8000),
  location         text not null default 'Remote' check (length(location) <= 120),
  work_mode        text not null default 'remote' check (work_mode in ('remote', 'hybrid', 'onsite')),
  salary_range     text not null default '' check (length(salary_range) <= 80),
  required_skills  text[] not null default '{}',
  min_cgpa         numeric(4,2) check (min_cgpa is null or min_cgpa between 0 and 10),
  is_demo          boolean not null default false,
  status           text not null default 'open' check (status in ('draft', 'open', 'closed')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists idx_job_postings_status on public.job_postings (status, created_at desc);
create index if not exists idx_job_postings_hr on public.job_postings (hr_user_id);

create table if not exists public.applications (
  id                  uuid primary key default gen_random_uuid(),
  job_id              uuid not null references public.job_postings (id) on delete cascade,
  student_id          uuid not null references public.profiles (id) on delete cascade,
  resume_id           uuid references public.resumes (id) on delete set null,
  cover_note          text not null default '' check (length(cover_note) <= 1500),
  opted_in_at         timestamptz not null default now(),
  status              text not null default 'applied'
                      check (status in ('applied', 'reviewing', 'shortlisted', 'interview', 'offer', 'rejected', 'withdrawn')),
  match_score         integer not null default 0 check (match_score between 0 and 100),
  match_reasons_json  jsonb not null default '[]'::jsonb,
  updated_at          timestamptz not null default now(),
  unique (job_id, student_id)
);
create index if not exists idx_applications_job on public.applications (job_id, match_score desc);
create index if not exists idx_applications_student on public.applications (student_id, opted_in_at desc);

create table if not exists public.hr_private_notes (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references public.applications (id) on delete cascade,
  hr_user_id      uuid not null references public.profiles (id) on delete cascade,
  note            text not null check (length(note) between 1 and 2000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_hr_notes_app on public.hr_private_notes (application_id, created_at desc);

create table if not exists public.application_events (
  id              bigint generated always as identity primary key,
  application_id  uuid not null references public.applications (id) on delete cascade,
  actor_id        uuid references public.profiles (id) on delete set null,
  from_status     text not null,
  to_status       text not null,
  created_at      timestamptz not null default now()
);

drop trigger if exists trg_job_postings_updated_at on public.job_postings;
create trigger trg_job_postings_updated_at
  before insert or update on public.job_postings
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_applications_updated_at on public.applications;
create trigger trg_applications_updated_at
  before insert or update on public.applications
  for each row execute function public.touch_updated_at();

-- SECURITY DEFINER ownership helper (prevents RLS recursion)
create or replace function public.is_job_owner(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.job_postings jp
    where jp.id = p_job_id and jp.hr_user_id = auth.uid()
  );
$$;

create or replace function public.is_hr_for_application(p_app_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.applications a
    join public.job_postings jp on jp.id = a.job_id
    where a.id = p_app_id and jp.hr_user_id = auth.uid()
  );
$$;

create or replace function public.has_student_applied_to_hr(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.applications a
    join public.job_postings jp on jp.id = a.job_id
    where a.student_id = p_student_id
      and jp.hr_user_id = auth.uid()
      and a.status <> 'withdrawn'
  );
$$;

revoke all on function public.is_job_owner(uuid) from public;
revoke all on function public.is_hr_for_application(uuid) from public;
revoke all on function public.has_student_applied_to_hr(uuid) from public;
grant execute on function public.is_job_owner(uuid) to authenticated;
grant execute on function public.is_hr_for_application(uuid) to authenticated;
grant execute on function public.has_student_applied_to_hr(uuid) to authenticated;

-- Enable RLS
alter table public.job_postings enable row level security;
alter table public.applications enable row level security;
alter table public.hr_private_notes enable row level security;
alter table public.application_events enable row level security;

revoke all on public.job_postings, public.applications, public.hr_private_notes, public.application_events from anon, authenticated;
grant select, insert, update, delete on public.job_postings to authenticated;
grant select, insert, update on public.applications to authenticated;
grant select, insert, update, delete on public.hr_private_notes to authenticated;
grant select, insert on public.application_events to authenticated;

-- Job postings policies
drop policy if exists jp_select on public.job_postings;
create policy jp_select on public.job_postings
  for select to authenticated
  using (status = 'open' or hr_user_id = auth.uid() or public.is_admin());

drop policy if exists jp_hr_insert on public.job_postings;
create policy jp_hr_insert on public.job_postings
  for insert to authenticated
  with check (hr_user_id = auth.uid() and (public.is_verified_hr() or public.is_admin()));

drop policy if exists jp_hr_update on public.job_postings;
create policy jp_hr_update on public.job_postings
  for update to authenticated
  using (hr_user_id = auth.uid() or public.is_admin())
  with check (hr_user_id = auth.uid() or public.is_admin());

drop policy if exists jp_hr_delete on public.job_postings;
create policy jp_hr_delete on public.job_postings
  for delete to authenticated
  using (hr_user_id = auth.uid() or public.is_admin());

-- Applications policies (opt-in by student; HR only sees applicants to own postings)
drop policy if exists app_select on public.applications;
create policy app_select on public.applications
  for select to authenticated
  using (student_id = auth.uid() or public.is_job_owner(job_id) or public.is_admin());

drop policy if exists app_student_insert on public.applications;
create policy app_student_insert on public.applications
  for insert to authenticated
  with check (
    student_id = auth.uid()
    and status = 'applied'
    and exists (select 1 from public.job_postings jp where jp.id = job_id and jp.status = 'open')
  );

drop policy if exists app_update on public.applications;
create policy app_update on public.applications
  for update to authenticated
  using (student_id = auth.uid() or public.is_job_owner(job_id) or public.is_admin())
  with check (
    (student_id = auth.uid() and status = 'withdrawn')
    or public.is_job_owner(job_id)
    or public.is_admin()
  );

-- HR private notes: NEVER visible to students
drop policy if exists hr_notes_hr_only on public.hr_private_notes;
create policy hr_notes_hr_only on public.hr_private_notes
  for all to authenticated
  using (hr_user_id = auth.uid() and public.is_hr_for_application(application_id))
  with check (hr_user_id = auth.uid() and public.is_hr_for_application(application_id));

-- Application events: applicant + owning HR + admin can read
drop policy if exists app_events_select on public.application_events;
create policy app_events_select on public.application_events
  for select to authenticated
  using (
    public.is_hr_for_application(application_id)
    or public.is_admin()
    or exists (select 1 from public.applications a where a.id = application_id and a.student_id = auth.uid())
  );

drop policy if exists app_events_insert on public.application_events;
create policy app_events_insert on public.application_events
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and (
      public.is_hr_for_application(application_id)
      or public.is_admin()
      or exists (select 1 from public.applications a where a.id = application_id and a.student_id = auth.uid())
    )
  );

-- Narrowly scoped opt-in HR visibility on student profiles, skills, projects, certs & opted-in resumes
drop policy if exists profiles_hr_optin_select on public.profiles;
create policy profiles_hr_optin_select on public.profiles
  for select to authenticated
  using (public.is_verified_hr() and public.has_student_applied_to_hr(id));

drop policy if exists sp_hr_optin_select on public.student_profiles;
create policy sp_hr_optin_select on public.student_profiles
  for select to authenticated
  using (
    public.is_verified_hr()
    and (open_to_hr_contact = true or public.has_student_applied_to_hr(user_id))
  );

drop policy if exists ss_hr_optin_select on public.student_skills;
create policy ss_hr_optin_select on public.student_skills
  for select to authenticated
  using (public.is_verified_hr() and public.has_student_applied_to_hr(user_id));

drop policy if exists sprj_hr_optin_select on public.student_projects;
create policy sprj_hr_optin_select on public.student_projects
  for select to authenticated
  using (public.is_verified_hr() and public.has_student_applied_to_hr(user_id));

drop policy if exists scert_hr_optin_select on public.student_certificates;
create policy scert_hr_optin_select on public.student_certificates
  for select to authenticated
  using (public.is_verified_hr() and public.has_student_applied_to_hr(user_id));

commit;
