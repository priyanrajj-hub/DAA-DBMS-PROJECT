-- AllocIQ Career Platform — Phase 10 Migration:
-- 1) Opt-in student social & coding connections (Instagram, LeetCode + cached public stats, contact email).
-- 2) Built-in HR Technical & Coding Assessments with cheat-proof server-side MCQ grading RPC.
-- Uses (select auth.uid()) and covering FK indexes from day one for zero advisor warnings.

begin;

-- 1. Extend public.student_profiles (idempotent)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'instagram_url') then
    alter table public.student_profiles add column instagram_url text not null default '' check (instagram_url = '' or instagram_url ~* '^https://(www\.)?instagram\.com/');
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'leetcode_username') then
    alter table public.student_profiles add column leetcode_username text not null default '' check (leetcode_username = '' or leetcode_username ~ '^[A-Za-z0-9_-]{1,40}$');
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'contact_email') then
    alter table public.student_profiles add column contact_email text not null default '' check (length(contact_email) <= 160);
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'leetcode_stats_json') then
    alter table public.student_profiles add column leetcode_stats_json jsonb;
  end if;
end $$;

-- 2. HR Technical & Coding Assessments
create table if not exists public.assessments (
  id                uuid primary key default gen_random_uuid(),
  hr_user_id        uuid not null references public.profiles (id) on delete cascade,
  job_id            uuid references public.job_postings (id) on delete set null,
  title             text not null check (length(title) between 2 and 140),
  description       text not null default '' check (length(description) <= 2000),
  duration_minutes  integer not null default 30 check (duration_minutes between 5 and 180),
  pass_score        integer not null default 60 check (pass_score between 0 and 100),
  status            text not null default 'open' check (status in ('draft', 'open', 'closed')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists idx_assessments_hr on public.assessments (hr_user_id, created_at desc);
create index if not exists idx_assessments_job on public.assessments (job_id);

create table if not exists public.assessment_questions (
  id             uuid primary key default gen_random_uuid(),
  assessment_id  uuid not null references public.assessments (id) on delete cascade,
  order_no       integer not null default 1 check (order_no >= 1),
  kind           text not null check (kind in ('mcq', 'coding', 'short_answer')),
  prompt         text not null check (length(prompt) between 5 and 4000),
  options_json   jsonb not null default '[]'::jsonb,
  starter_code   text not null default '' check (length(starter_code) <= 4000),
  language       text not null default 'python' check (language in ('python', 'javascript', 'cpp', 'java', 'sql', 'text')),
  external_url   text not null default '' check (external_url = '' or external_url ~* '^https://'),
  points         integer not null default 10 check (points between 1 and 100),
  created_at     timestamptz not null default now()
);
create index if not exists idx_assessment_questions_asm on public.assessment_questions (assessment_id, order_no);

-- Strictly HR/admin-only answer keys & rubrics (students have ZERO read access!)
create table if not exists public.assessment_answer_keys (
  question_id           uuid primary key references public.assessment_questions (id) on delete cascade,
  assessment_id         uuid not null references public.assessments (id) on delete cascade,
  correct_option_index  integer check (correct_option_index is null or correct_option_index between 0 and 9),
  rubric                text not null default '' check (length(rubric) <= 2000)
);
create index if not exists idx_assessment_keys_asm on public.assessment_answer_keys (assessment_id);

create table if not exists public.assessment_assignments (
  id              uuid primary key default gen_random_uuid(),
  assessment_id   uuid not null references public.assessments (id) on delete cascade,
  student_id      uuid not null references public.profiles (id) on delete cascade,
  application_id  uuid references public.applications (id) on delete set null,
  assigned_by     uuid not null references public.profiles (id) on delete cascade,
  due_at          timestamptz,
  status          text not null default 'assigned' check (status in ('assigned', 'in_progress', 'submitted', 'graded')),
  created_at      timestamptz not null default now(),
  unique (assessment_id, student_id)
);
create index if not exists idx_asm_assign_student on public.assessment_assignments (student_id, created_at desc);
create index if not exists idx_asm_assign_asm on public.assessment_assignments (assessment_id);
create index if not exists idx_asm_assign_app on public.assessment_assignments (application_id);
create index if not exists idx_asm_assign_by on public.assessment_assignments (assigned_by);

create table if not exists public.assessment_submissions (
  id             uuid primary key default gen_random_uuid(),
  assessment_id  uuid not null references public.assessments (id) on delete cascade,
  student_id     uuid not null references public.profiles (id) on delete cascade,
  answers_json   jsonb not null default '{}'::jsonb,
  auto_score     integer not null default 0 check (auto_score between 0 and 100),
  manual_score   integer check (manual_score is null or manual_score between 0 and 100),
  total_score    integer not null default 0 check (total_score between 0 and 100),
  hr_feedback    text not null default '' check (length(hr_feedback) <= 2000),
  status         text not null default 'submitted' check (status in ('submitted', 'graded')),
  submitted_at   timestamptz not null default now(),
  graded_at      timestamptz,
  unique (assessment_id, student_id)
);
create index if not exists idx_asm_sub_asm on public.assessment_submissions (assessment_id, submitted_at desc);
create index if not exists idx_asm_sub_student on public.assessment_submissions (student_id);

drop trigger if exists trg_assessments_updated_at on public.assessments;
create trigger trg_assessments_updated_at before insert or update on public.assessments
  for each row execute function public.touch_updated_at();

-- Helper functions (SECURITY DEFINER, fixed search_path, anon revoked)
create or replace function public.is_assessment_owner(p_assessment_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.assessments a
    where a.id = p_assessment_id and a.hr_user_id = (select auth.uid())
  );
$$;

create or replace function public.is_assigned_to_assessment(p_assessment_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.assessment_assignments aa
    where aa.assessment_id = p_assessment_id and aa.student_id = (select auth.uid())
  );
$$;

-- Cheat-proof server-side MCQ grading RPC (never exposes answer keys to student!)
create or replace function public.submit_assessment(p_assessment_id uuid, p_answers jsonb)
returns public.assessment_submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_asm public.assessments;
  v_q record;
  v_total_pts integer := 0;
  v_mcq_pts integer := 0;
  v_mcq_earned integer := 0;
  v_has_manual boolean := false;
  v_ans_val text;
  v_auto_pct integer := 0;
  v_status text := 'submitted';
  v_sub public.assessment_submissions;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select * into v_asm from public.assessments where id = p_assessment_id;
  if not found or v_asm.status <> 'open' then
    raise exception 'Assessment is not open' using errcode = 'P0002';
  end if;
  if not public.is_assigned_to_assessment(p_assessment_id) then
    raise exception 'You are not assigned to this assessment' using errcode = '42501';
  end if;
  if exists (select 1 from public.assessment_submissions where assessment_id = p_assessment_id and student_id = v_uid) then
    raise exception 'Assessment already submitted' using errcode = '23505';
  end if;

  for v_q in
    select q.id, q.kind, q.points, k.correct_option_index
    from public.assessment_questions q
    left join public.assessment_answer_keys k on k.question_id = q.id
    where q.assessment_id = p_assessment_id
    order by q.order_no
  loop
    v_total_pts := v_total_pts + v_q.points;
    if v_q.kind = 'mcq' then
      v_mcq_pts := v_mcq_pts + v_q.points;
      v_ans_val := coalesce(p_answers ->> (v_q.id::text), '');
      if v_ans_val ~ '^[0-9]+$' and v_q.correct_option_index is not null
         and (v_ans_val::integer = v_q.correct_option_index) then
        v_mcq_earned := v_mcq_earned + v_q.points;
      end if;
    else
      v_has_manual := true;
    end if;
  end loop;

  if v_total_pts > 0 then
    v_auto_pct := round((100.0 * v_mcq_earned) / v_total_pts)::integer;
  end if;
  if not v_has_manual then
    v_status := 'graded';
  end if;

  insert into public.assessment_submissions (
    assessment_id, student_id, answers_json, auto_score, manual_score, total_score, status, graded_at
  )
  values (
    p_assessment_id,
    v_uid,
    coalesce(p_answers, '{}'::jsonb),
    v_auto_pct,
    case when not v_has_manual then 0 else null end,
    v_auto_pct,
    v_status,
    case when not v_has_manual then now() else null end
  )
  returning * into v_sub;

  update public.assessment_assignments
     set status = v_status
   where assessment_id = p_assessment_id and student_id = v_uid;

  return v_sub;
end;
$$;

revoke execute on function public.is_assessment_owner(uuid) from public, anon;
revoke execute on function public.is_assigned_to_assessment(uuid) from public, anon;
revoke execute on function public.submit_assessment(uuid, jsonb) from public, anon;
grant execute on function public.is_assessment_owner(uuid) to authenticated;
grant execute on function public.is_assigned_to_assessment(uuid) to authenticated;
grant execute on function public.submit_assessment(uuid, jsonb) to authenticated;

-- RLS
alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.assessment_answer_keys enable row level security;
alter table public.assessment_assignments enable row level security;
alter table public.assessment_submissions enable row level security;

revoke all on public.assessments, public.assessment_questions, public.assessment_answer_keys,
  public.assessment_assignments, public.assessment_submissions from anon, authenticated;

grant select, insert, update, delete on public.assessments to authenticated;
grant select, insert, update, delete on public.assessment_questions to authenticated;
grant select, insert, update, delete on public.assessment_answer_keys to authenticated;
grant select, insert, update, delete on public.assessment_assignments to authenticated;
grant select, update on public.assessment_submissions to authenticated;

-- Assessments policies
drop policy if exists asm_select on public.assessments;
create policy asm_select on public.assessments for select to authenticated
  using (hr_user_id = (select auth.uid()) or public.is_admin() or public.is_assigned_to_assessment(id));
drop policy if exists asm_hr_insert on public.assessments;
create policy asm_hr_insert on public.assessments for insert to authenticated
  with check (hr_user_id = (select auth.uid()) and (public.is_verified_hr() or public.is_admin()));
drop policy if exists asm_hr_update on public.assessments;
create policy asm_hr_update on public.assessments for update to authenticated
  using (hr_user_id = (select auth.uid()) or public.is_admin())
  with check (hr_user_id = (select auth.uid()) or public.is_admin());
drop policy if exists asm_hr_delete on public.assessments;
create policy asm_hr_delete on public.assessments for delete to authenticated
  using (hr_user_id = (select auth.uid()) or public.is_admin());

-- Questions policies (HR owner, admin, or assigned student — never exposes answer keys!)
drop policy if exists asmq_select on public.assessment_questions;
create policy asmq_select on public.assessment_questions for select to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin() or public.is_assigned_to_assessment(assessment_id));
drop policy if exists asmq_hr_insert on public.assessment_questions;
create policy asmq_hr_insert on public.assessment_questions for insert to authenticated
  with check (public.is_assessment_owner(assessment_id) or public.is_admin());
drop policy if exists asmq_hr_update on public.assessment_questions;
create policy asmq_hr_update on public.assessment_questions for update to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin())
  with check (public.is_assessment_owner(assessment_id) or public.is_admin());
drop policy if exists asmq_hr_delete on public.assessment_questions;
create policy asmq_hr_delete on public.assessment_questions for delete to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin());

-- Answer keys strictly HR owner / admin ONLY (students CANNOT read!)
drop policy if exists asmk_hr_only on public.assessment_answer_keys;
create policy asmk_hr_only on public.assessment_answer_keys for all to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin())
  with check (public.is_assessment_owner(assessment_id) or public.is_admin());

-- Assignments policies
drop policy if exists asma_select on public.assessment_assignments;
create policy asma_select on public.assessment_assignments for select to authenticated
  using (student_id = (select auth.uid()) or public.is_assessment_owner(assessment_id) or public.is_admin());
drop policy if exists asma_hr_insert on public.assessment_assignments;
create policy asma_hr_insert on public.assessment_assignments for insert to authenticated
  with check (assigned_by = (select auth.uid()) and (public.is_assessment_owner(assessment_id) or public.is_admin()));
drop policy if exists asma_hr_update on public.assessment_assignments;
create policy asma_hr_update on public.assessment_assignments for update to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin())
  with check (public.is_assessment_owner(assessment_id) or public.is_admin());
drop policy if exists asma_hr_delete on public.assessment_assignments;
create policy asma_hr_delete on public.assessment_assignments for delete to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin());

-- Submissions policies (students read own only; inserts happen ONLY through submit_assessment RPC; HR owner grades!)
drop policy if exists asms_select on public.assessment_submissions;
create policy asms_select on public.assessment_submissions for select to authenticated
  using (student_id = (select auth.uid()) or public.is_assessment_owner(assessment_id) or public.is_admin());
drop policy if exists asms_hr_update on public.assessment_submissions;
create policy asms_hr_update on public.assessment_submissions for update to authenticated
  using (public.is_assessment_owner(assessment_id) or public.is_admin())
  with check (public.is_assessment_owner(assessment_id) or public.is_admin());

commit;
