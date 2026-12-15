-- AllocIQ Career Platform — Phase 1 Migration: Accounts, RBAC, RLS, Rate Limits, Audit & Private Storage
-- Safe to run in Supabase SQL Editor or via `supabase db push`.
-- Never exposes service_role or sensitive user data to unauthorized callers.

begin;

-- 1. Role & HR verification enums (idempotent)
do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role' and typnamespace = 'public'::regnamespace) then
    create type public.user_role as enum ('student', 'hr', 'admin');
  end if;
  if not exists (select 1 from pg_type where typname = 'hr_verification_status' and typnamespace = 'public'::regnamespace) then
    create type public.hr_verification_status as enum ('none', 'pending', 'verified', 'rejected');
  end if;
end $$;

-- 2. Profiles table (replaces starter `is_hr` boolean schema cleanly)
create table if not exists public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  role           public.user_role not null default 'student',
  hr_status      public.hr_verification_status not null default 'none',
  full_name      text not null default '' check (length(full_name) <= 100),
  headline       text not null default '' check (length(headline) <= 160),
  company_name   text not null default '' check (length(company_name) <= 120),
  portfolio_url  text not null default '' check (portfolio_url = '' or portfolio_url ~* '^https://'),
  github_url     text not null default '' check (github_url = '' or github_url ~* '^https://github\.com/'),
  email_visible  boolean not null default false,
  ai_consent     boolean not null default false,
  ai_consent_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint chk_hr_status_matches_role check (
    (role = 'hr' and hr_status = 'verified')
    or (role = 'student' and hr_status in ('none', 'pending', 'rejected'))
    or (role = 'admin')
  )
);

-- If upgrading from the starter schema (had `name` / `is_hr`), add/backfill missing columns safely.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'name'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'full_name'
  ) then
    alter table public.profiles rename column name to full_name;
  end if;

  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'role') then
    alter table public.profiles add column role public.user_role not null default 'student';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'hr_status') then
    alter table public.profiles add column hr_status public.hr_verification_status not null default 'none';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'company_name') then
    alter table public.profiles add column company_name text not null default '';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'github_url') then
    alter table public.profiles add column github_url text not null default '';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_visible') then
    alter table public.profiles add column email_visible boolean not null default false;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'ai_consent') then
    alter table public.profiles add column ai_consent boolean not null default false;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'ai_consent_at') then
    alter table public.profiles add column ai_consent_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'created_at') then
    alter table public.profiles add column created_at timestamptz not null default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'updated_at') then
    alter table public.profiles add column updated_at timestamptz not null default now();
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_hr'
  ) then
    update public.profiles
       set role = 'hr', hr_status = 'verified'
     where is_hr = true and role = 'student';
  end if;
end $$;

create index if not exists idx_profiles_role_status on public.profiles (role, hr_status);

-- 3. Audit log (append-only; admin read only)
create table if not exists public.career_audit_log (
  id           bigint generated always as identity primary key,
  actor_id     uuid references auth.users (id) on delete set null,
  actor_role   text not null default 'system',
  action       text not null check (length(action) between 1 and 80),
  entity_type  text not null check (length(entity_type) between 1 and 60),
  entity_id    text,
  detail       jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists idx_career_audit_created on public.career_audit_log (created_at desc, id desc);

-- 4. Serverless-safe rate-limit buckets (service_role / RPC only)
create table if not exists public.rate_limits (
  user_key      text not null check (length(user_key) between 1 and 120),
  bucket        text not null check (length(bucket) between 1 and 80),
  window_start  timestamptz not null default now(),
  count         integer not null default 0 check (count >= 0),
  primary key (user_key, bucket)
);

-- 5. Messages table (hardened starter table; Phase 7 expands with conversations, blocks & attachments)
create table if not exists public.messages (
  id          bigint generated always as identity primary key,
  sender      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipient   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (length(body) between 1 and 2000),
  created_at  timestamptz not null default now(),
  constraint chk_no_self_message check (sender <> recipient)
);
create index if not exists idx_messages_pair_created on public.messages (sender, recipient, created_at);

-- 6. SECURITY DEFINER helper functions (fixed search_path to prevent hijacking and avoid RLS recursion)
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select p.role from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.role = 'admin' from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.is_verified_hr(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.role = 'hr' and p.hr_status = 'verified' from public.profiles p where p.id = p_user_id),
    false
  );
$$;

create or replace function public.can_message_pair(p_sender uuid, p_recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_sender is not null
     and p_recipient is not null
     and p_sender <> p_recipient
     and exists (
       select 1
       from public.profiles p
       where p.id in (p_sender, p_recipient)
         and ((p.role = 'hr' and p.hr_status = 'verified') or p.role = 'admin')
     );
$$;

-- 7. Timestamp & role-protection triggers on public.profiles
create or replace function public.set_profiles_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  if new.ai_consent = true and (tg_op = 'INSERT' or coalesce(old.ai_consent, false) = false) then
    new.ai_consent_at := coalesce(new.ai_consent_at, now());
  elsif new.ai_consent = false then
    new.ai_consent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before insert or update on public.profiles
  for each row execute function public.set_profiles_updated_at();

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_allow text := current_setting('app.allow_role_change', true);
  v_is_privileged boolean := (
    coalesce(v_allow, '') = 'true'
    or current_user in ('postgres', 'supabase_admin', 'supabase_auth_admin')
    or coalesce(auth.role(), '') = 'service_role'
  );
begin
  if not v_is_privileged and not public.is_admin() then
    if tg_op = 'INSERT' then
      if new.role <> 'student' or new.hr_status <> 'none' then
        raise exception 'Only an admin can assign hr or admin roles' using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.role is distinct from old.role or new.hr_status is distinct from old.hr_status then
        raise exception 'Only an admin can modify role or hr_status' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_protect_role on public.profiles;
create trigger trg_profiles_protect_role
  before insert or update on public.profiles
  for each row execute function public.protect_profile_role();

-- 8. Auto-create student profile on Supabase Auth signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  perform set_config('app.allow_role_change', 'true', true);
  v_name := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'Student'), '@', 1)), 100);
  insert into public.profiles (id, role, hr_status, full_name)
  values (new.id, 'student', 'none', v_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 9. Controlled RPCs: student HR verification request + admin-only role grant + atomic rate limit
create or replace function public.request_hr_verification(p_company_name text)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.profiles;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if length(trim(coalesce(p_company_name, ''))) < 2 then
    raise exception 'Company name is required' using errcode = '22023';
  end if;

  perform set_config('app.allow_role_change', 'true', true);
  update public.profiles
     set company_name = left(trim(p_company_name), 120),
         hr_status = 'pending',
         updated_at = now()
   where id = v_uid and role = 'student'
   returning * into v_row;

  if not found then
    raise exception 'Only student accounts can request HR verification' using errcode = '42501';
  end if;

  insert into public.career_audit_log (actor_id, actor_role, action, entity_type, entity_id, detail)
  values (v_uid, 'student', 'HR_VERIFICATION_REQUESTED', 'profiles', v_uid::text, jsonb_build_object('company_name', v_row.company_name));

  return v_row;
end;
$$;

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
  v_actor uuid := auth.uid();
  v_is_service boolean := coalesce(auth.role(), '') = 'service_role'
    or (v_actor is null and session_user in ('postgres', 'supabase_admin'));
  v_status public.hr_verification_status;
  v_old public.profiles;
  v_row public.profiles;
begin
  if not v_is_service and not public.is_admin() then
    raise exception 'Forbidden: admin role required' using errcode = '42501';
  end if;

  select * into v_old from public.profiles where id = p_target_user;
  if not found then
    raise exception 'Target profile not found' using errcode = 'P0002';
  end if;

  if p_new_role = 'hr' then
    v_status := 'verified';
  elsif p_new_role = 'admin' then
    v_status := coalesce(p_new_hr_status, v_old.hr_status, 'none');
  else
    v_status := coalesce(p_new_hr_status, 'none');
    if v_status = 'verified' then
      v_status := 'none';
    end if;
  end if;

  perform set_config('app.allow_role_change', 'true', true);
  update public.profiles
     set role = p_new_role,
         hr_status = v_status,
         updated_at = now()
   where id = p_target_user
   returning * into v_row;

  insert into public.career_audit_log (actor_id, actor_role, action, entity_type, entity_id, detail)
  values (
    v_actor,
    case when v_is_service and v_actor is null then 'service_role' else 'admin' end,
    'SET_USER_ROLE',
    'profiles',
    p_target_user::text,
    jsonb_build_object(
      'old_role', v_old.role,
      'new_role', v_row.role,
      'old_hr_status', v_old.hr_status,
      'new_hr_status', v_row.hr_status
    )
  );

  return v_row;
end;
$$;

create or replace function public.consume_rate_limit(
  p_user_key text,
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(p_window_seconds, 1));
  v_rec public.rate_limits;
begin
  insert into public.rate_limits (user_key, bucket, window_start, count)
  values (left(p_user_key, 120), left(p_bucket, 80), v_now, 1)
  on conflict (user_key, bucket) do update
    set count = case
      when public.rate_limits.window_start + v_window <= v_now then 1
      else public.rate_limits.count + 1
    end,
    window_start = case
      when public.rate_limits.window_start + v_window <= v_now then v_now
      else public.rate_limits.window_start
    end
  returning * into v_rec;

  return query select
    v_rec.count <= p_limit,
    greatest(p_limit - v_rec.count, 0),
    v_rec.window_start + v_window;
end;
$$;

-- Restrict RPC execute permissions explicitly
revoke all on function public.current_user_role() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_verified_hr(uuid) from public;
revoke all on function public.can_message_pair(uuid, uuid) from public;
revoke all on function public.request_hr_verification(text) from public;
revoke all on function public.admin_set_user_role(uuid, public.user_role, public.hr_verification_status) from public;
revoke all on function public.consume_rate_limit(text, text, integer, integer) from public, anon, authenticated;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_verified_hr(uuid) to authenticated;
grant execute on function public.can_message_pair(uuid, uuid) to authenticated;
grant execute on function public.request_hr_verification(text) to authenticated;
grant execute on function public.admin_set_user_role(uuid, public.user_role, public.hr_verification_status) to authenticated, service_role;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;

-- 10. Enable RLS on all tables
alter table public.profiles enable row level security;
alter table public.career_audit_log enable row level security;
alter table public.rate_limits enable row level security;
alter table public.messages enable row level security;

-- Tight column-level grants on profiles (students/HR can never directly write role or hr_status)
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, full_name, headline, company_name, portfolio_url, github_url, email_visible, ai_consent, ai_consent_at)
  on public.profiles to authenticated;
grant update (full_name, headline, company_name, portfolio_url, github_url, email_visible, ai_consent, ai_consent_at)
  on public.profiles to authenticated;

revoke all on public.career_audit_log from anon, authenticated;
grant select on public.career_audit_log to authenticated;

revoke all on public.rate_limits from anon, authenticated;

revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
grant insert (sender, recipient, body) on public.messages to authenticated;

-- Drop legacy starter policies if present before recreating strict ones
drop policy if exists read_profiles on public.profiles;
drop policy if exists add_own on public.profiles;
drop policy if exists edit_own on public.profiles;
drop policy if exists profiles_select_own_or_hr_or_admin on public.profiles;
drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists profiles_update_own on public.profiles;

-- Students see ONLY their own profile + verified HR directory + admins see all.
create policy profiles_select_own_or_hr_or_admin on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or (role = 'hr' and hr_status = 'verified')
    or public.is_admin()
  );

create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (
    id = auth.uid()
    and role = 'student'
    and hr_status = 'none'
  );

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Audit log: admin read only; no direct client writes
drop policy if exists audit_admin_read on public.career_audit_log;
create policy audit_admin_read on public.career_audit_log
  for select to authenticated
  using (public.is_admin());

-- Messages: participants read own; sending requires verified HR or admin participation (no student-to-student or self DMs)
drop policy if exists read_mine on public.messages;
drop policy if exists send_with_hr on public.messages;
drop policy if exists messages_select_own on public.messages;
drop policy if exists messages_insert_with_verified_hr on public.messages;

create policy messages_select_own on public.messages
  for select to authenticated
  using (auth.uid() in (sender, recipient));

create policy messages_insert_with_verified_hr on public.messages
  for insert to authenticated
  with check (
    sender = auth.uid()
    and public.can_message_pair(sender, recipient)
  );

-- Enable Realtime on messages idempotently
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
     ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- 11. Private Storage buckets & owner-only RLS policies
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'resumes',
      'resumes',
      false,
      2097152,
      array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain'
      ]
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'chat-attachments',
      'chat-attachments',
      false,
      5242880,
      array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain',
        'image/png',
        'image/jpeg'
      ]
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
  end if;
end $$;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists resumes_owner_select on storage.objects;
    drop policy if exists resumes_owner_insert on storage.objects;
    drop policy if exists resumes_owner_update on storage.objects;
    drop policy if exists resumes_owner_delete on storage.objects;

    create policy resumes_owner_select on storage.objects
      for select to authenticated
      using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

    create policy resumes_owner_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

    create policy resumes_owner_update on storage.objects
      for update to authenticated
      using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

    create policy resumes_owner_delete on storage.objects
      for delete to authenticated
      using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

    drop policy if exists chat_att_owner_select on storage.objects;
    drop policy if exists chat_att_owner_insert on storage.objects;
    drop policy if exists chat_att_owner_delete on storage.objects;

    create policy chat_att_owner_select on storage.objects
      for select to authenticated
      using (bucket_id = 'chat-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

    create policy chat_att_owner_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'chat-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

    create policy chat_att_owner_delete on storage.objects
      for delete to authenticated
      using (bucket_id = 'chat-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;

commit;
