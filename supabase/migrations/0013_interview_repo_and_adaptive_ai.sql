-- AllocIQ — Phase 13 Migration (Problems 14.008 & 14.009):
-- 1) Expand user_role enum with trainer, coordinator, placement_officer (add values separately outside txn if needed).
-- 2) Problem 14.008: Anonymized Student Placement Interview Experience Repository with full-text search (tsvector + GIN).
-- 3) Problem 14.009: Adaptive AI Interview & Evaluation Platform (configs, IRT sessions, turns, integrity events).
-- All RLS policies use (select auth.uid()), covering FK indexes, and zero anon SECURITY DEFINER execute.

-- Note: Enum additions (executed first outside transaction):
-- alter type public.user_role add value if not exists 'trainer';
-- alter type public.user_role add value if not exists 'coordinator';
-- alter type public.user_role add value if not exists 'placement_officer';

begin;

-- 1. Update profiles role constraint & helper functions
alter table public.profiles drop constraint if exists chk_hr_status_matches_role;
alter table public.profiles add constraint chk_hr_status_matches_role check (
  (role = 'hr' and hr_status = 'verified')
  or (role = 'student' and hr_status in ('none', 'pending', 'rejected'))
  or (role in ('admin', 'trainer', 'coordinator', 'placement_officer'))
);

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('admin', 'trainer', 'coordinator', 'placement_officer')
  );
$$;

create or replace function public.is_placement_officer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('admin', 'placement_officer')
  );
$$;

-- Update admin_set_user_role RPC to support trainer, coordinator, placement_officer
create or replace function public.admin_set_user_role(
  p_target_user uuid,
  p_new_role public.user_role,
  p_new_hr_status public.hr_verification_status default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status public.hr_verification_status;
  v_updated public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Admin role required' using errcode = '42501';
  end if;

  v_status := coalesce(
    p_new_hr_status,
    case
      when p_new_role = 'hr' then 'verified'::public.hr_verification_status
      else 'none'::public.hr_verification_status
    end
  );

  update public.profiles
     set role = p_new_role,
         hr_status = v_status,
         updated_at = now()
   where id = p_target_user
  returning * into v_updated;

  if not found then
    raise exception 'User profile not found' using errcode = 'P0002';
  end if;

  insert into public.career_audit_log (actor_id, actor_role, action, entity_type, entity_id, detail)
  values (
    auth.uid(),
    'admin',
    'SET_USER_ROLE',
    'profiles',
    p_target_user::text,
    jsonb_build_object('role', p_new_role::text, 'hr_status', v_status::text)
  );

  return v_updated;
end;
$$;

revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_placement_officer() from public, anon;
revoke execute on function public.admin_set_user_role(uuid, public.user_role, public.hr_verification_status) from public, anon;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_placement_officer() to authenticated;
grant execute on function public.admin_set_user_role(uuid, public.user_role, public.hr_verification_status) to authenticated;

-- 2. Problem 14.008: Anonymized Interview Experience Repository
create table if not exists public.interview_experiences (
  id                  uuid primary key default gen_random_uuid(),
  author_id           uuid references public.profiles (id) on delete set null,
  company_name        text not null check (length(company_name) between 1 and 120),
  role_title          text not null check (length(role_title) between 2 and 140),
  department          text not null default '' check (length(department) <= 60),
  batch_year          integer check (batch_year is null or batch_year between 2015 and 2035),
  rounds_json         jsonb not null default '[]'::jsonb,
  topics              text[] not null default '{}'::text[],
  technologies        text[] not null default '{}'::text[],
  technical_questions text[] not null default '{}'::text[],
  hr_questions        text[] not null default '{}'::text[],
  difficulty          text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  outcome             text not null default 'selected' check (outcome in ('selected', 'rejected', 'pending', 'withdrew')),
  prep_tips           text not null default '' check (length(prep_tips) <= 4000),
  overall_experience  text not null default '' check (length(overall_experience) <= 4000),
  is_anonymous        boolean not null default true,
  status              text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  is_demo             boolean not null default false,
  search_text         text generated always as (
    coalesce(company_name, '') || ' ' ||
    coalesce(role_title, '') || ' ' ||
    coalesce(department, '') || ' ' ||
    coalesce(prep_tips, '') || ' ' ||
    coalesce(overall_experience, '')
  ) stored,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists idx_iexp_author on public.interview_experiences (author_id);
create index if not exists idx_iexp_status_created on public.interview_experiences (status, created_at desc);
create index if not exists idx_iexp_company_role on public.interview_experiences (lower(company_name), lower(role_title));
create index if not exists idx_iexp_fts on public.interview_experiences using gin (to_tsvector('english', search_text));

drop trigger if exists trg_iexp_updated_at on public.interview_experiences;
create trigger trg_iexp_updated_at before insert or update on public.interview_experiences
  for each row execute function public.touch_updated_at();

alter table public.interview_experiences enable row level security;
revoke all on public.interview_experiences from anon, authenticated;
grant select, insert, update, delete on public.interview_experiences to authenticated;

-- Strict privacy: non-staff students CANNOT query author_id directly on other students' rows!
-- Verified anonymized experiences are served through get_verified_interview_experiences() RPC below.
drop policy if exists iexp_select on public.interview_experiences;
create policy iexp_select on public.interview_experiences for select to authenticated
  using (author_id = (select auth.uid()) or public.is_staff());
drop policy if exists iexp_insert_own on public.interview_experiences;
create policy iexp_insert_own on public.interview_experiences for insert to authenticated
  with check (author_id = (select auth.uid()) and (status = 'pending' or public.is_staff()));
drop policy if exists iexp_update on public.interview_experiences;
create policy iexp_update on public.interview_experiences for update to authenticated
  using (author_id = (select auth.uid()) or public.is_staff())
  with check ((author_id = (select auth.uid()) and status in ('pending', 'rejected')) or public.is_staff());
drop policy if exists iexp_delete on public.interview_experiences;
create policy iexp_delete on public.interview_experiences for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_staff());

-- Anonymized RPC for junior students & RAG assistant (NEVER returns author_id!)
create or replace function public.list_verified_experiences(
  p_company text default '',
  p_role text default '',
  p_difficulty text default '',
  p_search text default '',
  p_limit integer default 50
)
returns table (
  id uuid,
  company_name text,
  role_title text,
  department text,
  batch_year integer,
  rounds_json jsonb,
  topics text[],
  technologies text[],
  technical_questions text[],
  hr_questions text[],
  difficulty text,
  outcome text,
  prep_tips text,
  overall_experience text,
  is_demo boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id, e.company_name, e.role_title, e.department, e.batch_year,
    e.rounds_json, e.topics, e.technologies, e.technical_questions, e.hr_questions,
    e.difficulty, e.outcome, e.prep_tips, e.overall_experience, e.is_demo, e.created_at
  from public.interview_experiences e
  where e.status = 'verified'
    and (coalesce(p_company, '') = '' or e.company_name ilike '%' || p_company || '%')
    and (coalesce(p_role, '') = '' or e.role_title ilike '%' || p_role || '%')
    and (coalesce(p_difficulty, '') = '' or e.difficulty = p_difficulty)
    and (
      coalesce(p_search, '') = ''
      or to_tsvector('english', e.search_text) @@ plainto_tsquery('english', p_search)
      or array_to_string(e.topics || e.technologies || e.technical_questions || e.hr_questions, ' ') ilike '%' || p_search || '%'
    )
  order by e.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

revoke execute on function public.list_verified_experiences(text, text, text, text, integer) from public, anon;
grant execute on function public.list_verified_experiences(text, text, text, text, integer) to authenticated;

-- 3. Problem 14.009: Adaptive AI Interview & Evaluation Platform
create table if not exists public.ai_interview_configs (
  id                uuid primary key default gen_random_uuid(),
  created_by        uuid references public.profiles (id) on delete set null,
  company_name      text not null check (length(company_name) between 1 and 120),
  role_title        text not null check (length(role_title) between 2 and 140),
  company_profile   text not null default '' check (length(company_profile) <= 3000),
  job_description   text not null check (length(job_description) between 10 and 8000),
  required_skills   text[] not null default '{}'::text[],
  knowledge_areas   text[] not null default '{}'::text[],
  target_department text not null default '' check (length(target_department) <= 60),
  duration_minutes  integer not null default 30 check (duration_minutes between 5 and 90),
  question_count    integer not null default 8 check (question_count between 3 and 20),
  shortlist_cutoff  integer not null default 70 check (shortlist_cutoff between 0 and 100),
  status            text not null default 'active' check (status in ('draft', 'active', 'closed')),
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists idx_ai_cfg_creator on public.ai_interview_configs (created_by);
create index if not exists idx_ai_cfg_status on public.ai_interview_configs (status, created_at desc);

create table if not exists public.ai_interview_sessions (
  id                      uuid primary key default gen_random_uuid(),
  config_id               uuid not null references public.ai_interview_configs (id) on delete cascade,
  student_id              uuid not null references public.profiles (id) on delete cascade,
  department              text not null default '' check (length(department) <= 60),
  current_theta           real not null default 0.0,
  current_difficulty      text not null default 'easy' check (current_difficulty in ('easy', 'medium', 'hard')),
  status                  text not null default 'in_progress' check (status in ('in_progress', 'completed', 'abandoned')),
  mode                    text not null default 'mixed' check (mode in ('text', 'voice', 'mixed')),
  identity_verified       boolean not null default false,
  identity_hash           text not null default '' check (length(identity_hash) <= 128),
  tab_switch_count        integer not null default 0,
  blur_count              integer not null default 0,
  paste_count             integer not null default 0,
  fullscreen_exit_count   integer not null default 0,
  integrity_score         integer not null default 100 check (integrity_score between 0 and 100),
  overall_score           real,
  competency_scores_json  jsonb not null default '{}'::jsonb,
  report_json             jsonb not null default '{}'::jsonb,
  shortlisted             boolean not null default false,
  started_at              timestamptz not null default now(),
  expires_at              timestamptz not null,
  completed_at            timestamptz,
  created_at              timestamptz not null default now()
);
create index if not exists idx_ai_sess_cfg on public.ai_interview_sessions (config_id, overall_score desc nulls last);
create index if not exists idx_ai_sess_student on public.ai_interview_sessions (student_id, created_at desc);

create table if not exists public.ai_interview_turns (
  id                      uuid primary key default gen_random_uuid(),
  session_id              uuid not null references public.ai_interview_sessions (id) on delete cascade,
  turn_no                 integer not null check (turn_no >= 1),
  is_followup             boolean not null default false,
  difficulty              text not null check (difficulty in ('easy', 'medium', 'hard')),
  difficulty_b            real not null default -1.0,
  topic                   text not null default '',
  question_text           text not null,
  answer_text             text not null default '',
  transcript_source       text not null default 'text' check (transcript_source in ('text', 'voice')),
  theta_after             real,
  score                   real,
  competency_scores_json  jsonb not null default '{}'::jsonb,
  feedback_text           text not null default '',
  model_answer            text not null default '',
  strengths_json          jsonb not null default '[]'::jsonb,
  gaps_json               jsonb not null default '[]'::jsonb,
  created_at              timestamptz not null default now(),
  answered_at             timestamptz
);
create index if not exists idx_ai_turns_sess on public.ai_interview_turns (session_id, turn_no);

create table if not exists public.ai_interview_events (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.ai_interview_sessions (id) on delete cascade,
  event_type  text not null check (event_type in ('identity_check', 'tab_switch', 'window_blur', 'paste', 'fullscreen_exit', 'timeout_submit', 'manual_submit')),
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists idx_ai_events_sess on public.ai_interview_events (session_id, created_at desc);

drop trigger if exists trg_ai_cfg_updated_at on public.ai_interview_configs;
create trigger trg_ai_cfg_updated_at before insert or update on public.ai_interview_configs
  for each row execute function public.touch_updated_at();

create or replace function public.is_interview_session_owner(p_session_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.ai_interview_sessions s
    where s.id = p_session_id and s.student_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_interview_session_owner(uuid) from public, anon;
grant execute on function public.is_interview_session_owner(uuid) to authenticated;

alter table public.ai_interview_configs enable row level security;
alter table public.ai_interview_sessions enable row level security;
alter table public.ai_interview_turns enable row level security;
alter table public.ai_interview_events enable row level security;

revoke all on public.ai_interview_configs, public.ai_interview_sessions,
  public.ai_interview_turns, public.ai_interview_events from anon, authenticated;

grant select, insert, update, delete on public.ai_interview_configs to authenticated;
grant select, insert, update, delete on public.ai_interview_sessions to authenticated;
grant select, insert, update on public.ai_interview_turns to authenticated;
grant select, insert on public.ai_interview_events to authenticated;

-- Config policies: students see active/closed configs; staff manages all
drop policy if exists aicfg_select on public.ai_interview_configs;
create policy aicfg_select on public.ai_interview_configs for select to authenticated
  using (status in ('active', 'closed') or public.is_staff());
drop policy if exists aicfg_staff_insert on public.ai_interview_configs;
create policy aicfg_staff_insert on public.ai_interview_configs for insert to authenticated
  with check (public.is_staff());
drop policy if exists aicfg_staff_update on public.ai_interview_configs;
create policy aicfg_staff_update on public.ai_interview_configs for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists aicfg_staff_delete on public.ai_interview_configs;
create policy aicfg_staff_delete on public.ai_interview_configs for delete to authenticated
  using (public.is_placement_officer());

-- Session policies: students own their sessions; staff views all for cohort analytics
drop policy if exists aisess_select on public.ai_interview_sessions;
create policy aisess_select on public.ai_interview_sessions for select to authenticated
  using (student_id = (select auth.uid()) or public.is_staff());
drop policy if exists aisess_insert_own on public.ai_interview_sessions;
create policy aisess_insert_own on public.ai_interview_sessions for insert to authenticated
  with check (student_id = (select auth.uid()));
drop policy if exists aisess_update on public.ai_interview_sessions;
create policy aisess_update on public.ai_interview_sessions for update to authenticated
  using (student_id = (select auth.uid()) or public.is_staff())
  with check (student_id = (select auth.uid()) or public.is_staff());
drop policy if exists aisess_delete on public.ai_interview_sessions;
create policy aisess_delete on public.ai_interview_sessions for delete to authenticated
  using (student_id = (select auth.uid()) or public.is_admin());

-- Turns policies
drop policy if exists aiturn_select on public.ai_interview_turns;
create policy aiturn_select on public.ai_interview_turns for select to authenticated
  using (public.is_interview_session_owner(session_id) or public.is_staff());
drop policy if exists aiturn_insert on public.ai_interview_turns;
create policy aiturn_insert on public.ai_interview_turns for insert to authenticated
  with check (public.is_interview_session_owner(session_id) or public.is_staff());
drop policy if exists aiturn_update on public.ai_interview_turns;
create policy aiturn_update on public.ai_interview_turns for update to authenticated
  using (public.is_interview_session_owner(session_id) or public.is_staff())
  with check (public.is_interview_session_owner(session_id) or public.is_staff());

-- Events policies (append-only for session owner)
drop policy if exists aievt_select on public.ai_interview_events;
create policy aievt_select on public.ai_interview_events for select to authenticated
  using (public.is_interview_session_owner(session_id) or public.is_staff());
drop policy if exists aievt_insert on public.ai_interview_events;
create policy aievt_insert on public.ai_interview_events for insert to authenticated
  with check (public.is_interview_session_owner(session_id));

commit;
