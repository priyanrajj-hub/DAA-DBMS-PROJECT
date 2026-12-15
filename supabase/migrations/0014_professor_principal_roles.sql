-- AllocIQ — Phase 15 Migration (5 Separate Role Portals):
-- Adds `professor` and `principal` roles to public.user_role,
-- updates profiles role check constraint, is_staff(), and is_placement_officer().
--
-- Note: Enum additions (executed first outside transaction):
-- alter type public.user_role add value if not exists 'professor';
-- alter type public.user_role add value if not exists 'principal';

begin;

alter table public.profiles drop constraint if exists chk_hr_status_matches_role;
alter table public.profiles add constraint chk_hr_status_matches_role check (
  (role = 'hr' and hr_status = 'verified')
  or (role = 'student' and hr_status in ('none', 'pending', 'rejected'))
  or (role in ('admin', 'trainer', 'coordinator', 'placement_officer', 'professor', 'principal'))
);

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('admin', 'trainer', 'coordinator', 'placement_officer', 'professor', 'principal')
  );
$$;

create or replace function public.is_placement_officer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('admin', 'placement_officer', 'principal')
  );
$$;

revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_placement_officer() from public, anon;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_placement_officer() to authenticated;

commit;
