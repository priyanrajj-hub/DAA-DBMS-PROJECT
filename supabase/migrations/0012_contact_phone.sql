-- AllocIQ Career Platform — Phase 11 Migration:
-- Add optional opt-in contact_phone on student_profiles so verified HR can place 1-click tel: calls
-- (stays strictly private until student applies or opts in to HR discovery).

begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'contact_phone'
  ) then
    alter table public.student_profiles
      add column contact_phone text not null default ''
      check (contact_phone = '' or contact_phone ~ '^\+?[0-9][0-9\s()-]{6,22}$');
  end if;
end $$;

commit;
