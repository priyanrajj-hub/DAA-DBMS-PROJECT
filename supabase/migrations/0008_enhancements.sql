-- AllocIQ Career Platform — Phase 9 Migration: Opt-In HR Resume Access (strictly per application)

begin;

-- SECURITY DEFINER helper: true iff caller is verified HR owning a job where the student
-- explicitly attached this resume_id in a non-withdrawn application.
create or replace function public.can_hr_read_resume(p_resume_id uuid)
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
    where a.resume_id = p_resume_id
      and jp.hr_user_id = auth.uid()
      and a.status <> 'withdrawn'
      and public.is_verified_hr()
  );
$$;

revoke all on function public.can_hr_read_resume(uuid) from public;
grant execute on function public.can_hr_read_resume(uuid) to authenticated;

drop policy if exists resumes_hr_optin_select on public.resumes;
create policy resumes_hr_optin_select on public.resumes
  for select to authenticated
  using (public.can_hr_read_resume(id));

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists resumes_hr_optin_select on storage.objects;
    create policy resumes_hr_optin_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'resumes'
        and exists (
          select 1 from public.resumes r
          where r.storage_path = storage.objects.name
            and public.can_hr_read_resume(r.id)
        )
      );
  end if;
end $$;

commit;
