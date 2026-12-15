-- AllocIQ Career Platform — Phase 7 Migration: Attachments, Unread Counts, Blocks, Reports, Interviews & Notifications

begin;

-- 1. Extend messages table with attachments and read receipts (idempotent)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'attachment_path') then
    alter table public.messages add column attachment_path text;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'attachment_name') then
    alter table public.messages add column attachment_name text;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'attachment_mime') then
    alter table public.messages add column attachment_mime text;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'attachment_size') then
    alter table public.messages add column attachment_size integer;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'read_at') then
    alter table public.messages add column read_at timestamptz;
  end if;
end $$;

grant insert (sender, recipient, body, attachment_path, attachment_name, attachment_mime, attachment_size) on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;

drop policy if exists messages_recipient_mark_read on public.messages;
create policy messages_recipient_mark_read on public.messages
  for update to authenticated
  using (recipient = auth.uid())
  with check (recipient = auth.uid());

-- 2. Block list
create table if not exists public.blocked_users (
  blocker_id  uuid not null references public.profiles (id) on delete cascade,
  blocked_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint chk_no_self_block check (blocker_id <> blocked_id)
);

-- Update can_message_pair to enforce mutual block list!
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
     and not exists (
       select 1 from public.blocked_users b
       where (b.blocker_id = p_sender and b.blocked_id = p_recipient)
          or (b.blocker_id = p_recipient and b.blocked_id = p_sender)
     )
     and exists (
       select 1 from public.profiles p
       where p.id in (p_sender, p_recipient)
         and ((p.role = 'hr' and p.hr_status = 'verified') or p.role = 'admin')
     );
$$;

-- 3. Abuse reports (reporter creates; admin reads/resolves)
create table if not exists public.abuse_reports (
  id                uuid primary key default gen_random_uuid(),
  reporter_id       uuid not null references public.profiles (id) on delete cascade,
  reported_user_id  uuid not null references public.profiles (id) on delete cascade,
  message_id        bigint references public.messages (id) on delete set null,
  reason            text not null check (length(reason) between 5 and 1000),
  status            text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at        timestamptz not null default now()
);

-- 4. Interview scheduling (timezone-aware UTC timestamps + IANA zone)
create table if not exists public.interviews (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null references public.profiles (id) on delete cascade,
  hr_user_id    uuid not null references public.profiles (id) on delete cascade,
  job_id        uuid references public.job_postings (id) on delete set null,
  title         text not null check (length(title) between 2 and 160),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  timezone      text not null default 'UTC' check (length(timezone) between 1 and 64),
  meeting_mode  text not null default 'webrtc' check (meeting_mode in ('webrtc', 'jitsi', 'external')),
  meeting_ref   text not null default '',
  status        text not null default 'scheduled' check (status in ('scheduled', 'rescheduled', 'cancelled', 'completed')),
  created_at    timestamptz not null default now(),
  constraint chk_interview_times check (ends_at > starts_at)
);
create index if not exists idx_interviews_participants on public.interviews (student_id, hr_user_id, starts_at);

-- 5. In-app notifications
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (length(kind) between 1 and 40),
  title       text not null check (length(title) between 1 and 140),
  body        text not null default '' check (length(body) <= 500),
  link_page   text not null default 'career',
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists idx_notifications_user_unread on public.notifications (user_id, read_at, created_at desc);

-- RLS
alter table public.blocked_users enable row level security;
alter table public.abuse_reports enable row level security;
alter table public.interviews enable row level security;
alter table public.notifications enable row level security;

revoke all on public.blocked_users, public.abuse_reports, public.interviews, public.notifications from anon, authenticated;
grant select, insert, delete on public.blocked_users to authenticated;
grant select, insert, update on public.abuse_reports to authenticated;
grant select, insert, update on public.interviews to authenticated;
grant select, update on public.notifications to authenticated;

drop policy if exists blocks_owner_all on public.blocked_users;
create policy blocks_owner_all on public.blocked_users
  for all to authenticated
  using (blocker_id = auth.uid())
  with check (blocker_id = auth.uid());

drop policy if exists reports_insert_own on public.abuse_reports;
create policy reports_insert_own on public.abuse_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and reporter_id <> reported_user_id);

drop policy if exists reports_admin_select on public.abuse_reports;
create policy reports_admin_select on public.abuse_reports
  for select to authenticated
  using (public.is_admin());

drop policy if exists reports_admin_update on public.abuse_reports;
create policy reports_admin_update on public.abuse_reports
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists interviews_participant_select on public.interviews;
create policy interviews_participant_select on public.interviews
  for select to authenticated
  using (auth.uid() in (student_id, hr_user_id) or public.is_admin());

drop policy if exists interviews_hr_insert on public.interviews;
create policy interviews_hr_insert on public.interviews
  for insert to authenticated
  with check (hr_user_id = auth.uid() and (public.is_verified_hr() or public.is_admin()));

drop policy if exists interviews_participant_update on public.interviews;
create policy interviews_participant_update on public.interviews
  for update to authenticated
  using (auth.uid() in (student_id, hr_user_id) or public.is_admin())
  with check (auth.uid() in (student_id, hr_user_id) or public.is_admin());

drop policy if exists notif_owner_select on public.notifications;
create policy notif_owner_select on public.notifications
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists notif_owner_update on public.notifications;
create policy notif_owner_update on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Storage policy: allow conversation recipient to read shared chat attachments
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists chat_att_recipient_select on storage.objects;
    create policy chat_att_recipient_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'chat-attachments'
        and exists (
          select 1 from public.messages m
          where m.attachment_path = storage.objects.name
            and auth.uid() in (m.sender, m.recipient)
        )
      );
  end if;
end $$;

-- Enable Realtime on notifications and interviews idempotently
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
      alter publication supabase_realtime add table public.notifications;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'interviews') then
      alter publication supabase_realtime add table public.interviews;
    end if;
  end if;
end $$;

commit;
