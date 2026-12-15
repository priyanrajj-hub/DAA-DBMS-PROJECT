-- AllocIQ Career Platform — Performance Advisor Hardening:
-- 1) Add covering indexes for all 14 unindexed foreign keys.
-- 2) Wrap auth.uid() in (select auth.uid()) across all RLS policies to eliminate per-row re-evaluation (auth_rls_initplan).
-- 3) Consolidate duplicate permissive SELECT policies on profiles, resumes, student_profiles, student_skills,
--    student_projects, and student_certificates (eliminates multiple_permissive_policies warnings).

begin;

-- 1. Covering indexes for foreign keys
create index if not exists idx_abuse_reports_message on public.abuse_reports (message_id);
create index if not exists idx_abuse_reports_reported on public.abuse_reports (reported_user_id);
create index if not exists idx_abuse_reports_reporter on public.abuse_reports (reporter_id);
create index if not exists idx_app_events_actor on public.application_events (actor_id);
create index if not exists idx_app_events_application on public.application_events (application_id);
create index if not exists idx_applications_resume on public.applications (resume_id);
create index if not exists idx_ats_analyses_resume on public.ats_analyses (resume_id);
create index if not exists idx_blocked_users_blocked on public.blocked_users (blocked_id);
create index if not exists idx_career_audit_actor on public.career_audit_log (actor_id);
create index if not exists idx_hr_notes_hr_user on public.hr_private_notes (hr_user_id);
create index if not exists idx_interviews_hr_user on public.interviews (hr_user_id);
create index if not exists idx_interviews_job on public.interviews (job_id);
create index if not exists idx_messages_recipient on public.messages (recipient);
create index if not exists idx_roadmap_tasks_user_id on public.roadmap_tasks (user_id);

-- 2. Rewrite RLS policies with (select auth.uid()) and single permissive SELECT policy per table
drop policy if exists profiles_hr_optin_select on public.profiles;
drop policy if exists profiles_select_own_or_hr_or_admin on public.profiles;
create policy profiles_select_own_or_hr_or_admin on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (role = 'hr' and hr_status = 'verified')
    or public.is_admin()
    or (public.is_verified_hr() and public.has_student_applied_to_hr(id))
  );
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()) and role = 'student' and hr_status = 'none');
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists messages_select_own on public.messages;
create policy messages_select_own on public.messages
  for select to authenticated
  using ((select auth.uid()) in (sender, recipient));
drop policy if exists messages_insert_with_verified_hr on public.messages;
create policy messages_insert_with_verified_hr on public.messages
  for insert to authenticated
  with check (sender = (select auth.uid()) and public.can_message_pair(sender, recipient));
drop policy if exists messages_recipient_mark_read on public.messages;
create policy messages_recipient_mark_read on public.messages
  for update to authenticated
  using (recipient = (select auth.uid()))
  with check (recipient = (select auth.uid()));

-- student_profiles
drop policy if exists sp_owner_all on public.student_profiles;
drop policy if exists sp_hr_optin_select on public.student_profiles;
drop policy if exists sp_select on public.student_profiles;
drop policy if exists sp_insert_own on public.student_profiles;
drop policy if exists sp_update_own on public.student_profiles;
drop policy if exists sp_delete_own on public.student_profiles;
create policy sp_select on public.student_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (public.is_verified_hr() and (open_to_hr_contact = true or public.has_student_applied_to_hr(user_id))));
create policy sp_insert_own on public.student_profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy sp_update_own on public.student_profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy sp_delete_own on public.student_profiles for delete to authenticated using (user_id = (select auth.uid()));

-- student_educations
drop policy if exists se_owner_all on public.student_educations;
create policy se_owner_all on public.student_educations for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- student_skills
drop policy if exists ss_owner_all on public.student_skills;
drop policy if exists ss_hr_optin_select on public.student_skills;
drop policy if exists ss_select on public.student_skills;
drop policy if exists ss_insert_own on public.student_skills;
drop policy if exists ss_update_own on public.student_skills;
drop policy if exists ss_delete_own on public.student_skills;
create policy ss_select on public.student_skills for select to authenticated
  using (user_id = (select auth.uid()) or (public.is_verified_hr() and public.has_student_applied_to_hr(user_id)));
create policy ss_insert_own on public.student_skills for insert to authenticated with check (user_id = (select auth.uid()));
create policy ss_update_own on public.student_skills for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy ss_delete_own on public.student_skills for delete to authenticated using (user_id = (select auth.uid()));

-- student_projects
drop policy if exists sprj_owner_all on public.student_projects;
drop policy if exists sprj_hr_optin_select on public.student_projects;
drop policy if exists sprj_select on public.student_projects;
drop policy if exists sprj_insert_own on public.student_projects;
drop policy if exists sprj_update_own on public.student_projects;
drop policy if exists sprj_delete_own on public.student_projects;
create policy sprj_select on public.student_projects for select to authenticated
  using (user_id = (select auth.uid()) or (public.is_verified_hr() and public.has_student_applied_to_hr(user_id)));
create policy sprj_insert_own on public.student_projects for insert to authenticated with check (user_id = (select auth.uid()));
create policy sprj_update_own on public.student_projects for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy sprj_delete_own on public.student_projects for delete to authenticated using (user_id = (select auth.uid()));

-- student_certificates
drop policy if exists scert_owner_all on public.student_certificates;
drop policy if exists scert_hr_optin_select on public.student_certificates;
drop policy if exists scert_select on public.student_certificates;
drop policy if exists scert_insert_own on public.student_certificates;
drop policy if exists scert_update_own on public.student_certificates;
drop policy if exists scert_delete_own on public.student_certificates;
create policy scert_select on public.student_certificates for select to authenticated
  using (user_id = (select auth.uid()) or (public.is_verified_hr() and public.has_student_applied_to_hr(user_id)));
create policy scert_insert_own on public.student_certificates for insert to authenticated with check (user_id = (select auth.uid()));
create policy scert_update_own on public.student_certificates for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy scert_delete_own on public.student_certificates for delete to authenticated using (user_id = (select auth.uid()));

-- resumes
drop policy if exists resumes_owner_all on public.resumes;
drop policy if exists resumes_hr_optin_select on public.resumes;
drop policy if exists resumes_select on public.resumes;
drop policy if exists resumes_insert_own on public.resumes;
drop policy if exists resumes_update_own on public.resumes;
drop policy if exists resumes_delete_own on public.resumes;
create policy resumes_select on public.resumes for select to authenticated
  using (user_id = (select auth.uid()) or public.can_hr_read_resume(id));
create policy resumes_insert_own on public.resumes for insert to authenticated with check (user_id = (select auth.uid()));
create policy resumes_update_own on public.resumes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy resumes_delete_own on public.resumes for delete to authenticated using (user_id = (select auth.uid()));

-- ats_analyses
drop policy if exists ats_owner_select on public.ats_analyses;
create policy ats_owner_select on public.ats_analyses for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists ats_owner_insert on public.ats_analyses;
create policy ats_owner_insert on public.ats_analyses for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists ats_owner_delete on public.ats_analyses;
create policy ats_owner_delete on public.ats_analyses for delete to authenticated using (user_id = (select auth.uid()));

-- skill_roadmaps & roadmap_tasks
drop policy if exists roadmaps_owner_all on public.skill_roadmaps;
create policy roadmaps_owner_all on public.skill_roadmaps for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists roadmap_tasks_owner_all on public.roadmap_tasks;
create policy roadmap_tasks_owner_all on public.roadmap_tasks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- portfolio_reviews
drop policy if exists pr_owner_all on public.portfolio_reviews;
create policy pr_owner_all on public.portfolio_reviews for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- job_postings
drop policy if exists jp_select on public.job_postings;
create policy jp_select on public.job_postings for select to authenticated
  using (status = 'open' or hr_user_id = (select auth.uid()) or public.is_admin());
drop policy if exists jp_hr_insert on public.job_postings;
create policy jp_hr_insert on public.job_postings for insert to authenticated
  with check (hr_user_id = (select auth.uid()) and (public.is_verified_hr() or public.is_admin()));
drop policy if exists jp_hr_update on public.job_postings;
create policy jp_hr_update on public.job_postings for update to authenticated
  using (hr_user_id = (select auth.uid()) or public.is_admin())
  with check (hr_user_id = (select auth.uid()) or public.is_admin());
drop policy if exists jp_hr_delete on public.job_postings;
create policy jp_hr_delete on public.job_postings for delete to authenticated
  using (hr_user_id = (select auth.uid()) or public.is_admin());

-- applications
drop policy if exists app_select on public.applications;
create policy app_select on public.applications for select to authenticated
  using (student_id = (select auth.uid()) or public.is_job_owner(job_id) or public.is_admin());
drop policy if exists app_student_insert on public.applications;
create policy app_student_insert on public.applications for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and status = 'applied'
    and exists (select 1 from public.job_postings jp where jp.id = job_id and jp.status = 'open')
  );
drop policy if exists app_update on public.applications;
create policy app_update on public.applications for update to authenticated
  using (student_id = (select auth.uid()) or public.is_job_owner(job_id) or public.is_admin())
  with check (
    (student_id = (select auth.uid()) and status = 'withdrawn')
    or public.is_job_owner(job_id)
    or public.is_admin()
  );

-- hr_private_notes
drop policy if exists hr_notes_hr_only on public.hr_private_notes;
create policy hr_notes_hr_only on public.hr_private_notes for all to authenticated
  using (hr_user_id = (select auth.uid()) and public.is_hr_for_application(application_id))
  with check (hr_user_id = (select auth.uid()) and public.is_hr_for_application(application_id));

-- application_events
drop policy if exists app_events_select on public.application_events;
create policy app_events_select on public.application_events for select to authenticated
  using (
    public.is_hr_for_application(application_id)
    or public.is_admin()
    or exists (select 1 from public.applications a where a.id = application_id and a.student_id = (select auth.uid()))
  );
drop policy if exists app_events_insert on public.application_events;
create policy app_events_insert on public.application_events for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and (
      public.is_hr_for_application(application_id)
      or public.is_admin()
      or exists (select 1 from public.applications a where a.id = application_id and a.student_id = (select auth.uid()))
    )
  );

-- blocked_users
drop policy if exists blocks_owner_all on public.blocked_users;
create policy blocks_owner_all on public.blocked_users for all to authenticated
  using (blocker_id = (select auth.uid())) with check (blocker_id = (select auth.uid()));

-- abuse_reports
drop policy if exists reports_insert_own on public.abuse_reports;
create policy reports_insert_own on public.abuse_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and reporter_id <> reported_user_id);

-- interviews
drop policy if exists interviews_participant_select on public.interviews;
create policy interviews_participant_select on public.interviews for select to authenticated
  using ((select auth.uid()) in (student_id, hr_user_id) or public.is_admin());
drop policy if exists interviews_hr_insert on public.interviews;
create policy interviews_hr_insert on public.interviews for insert to authenticated
  with check (hr_user_id = (select auth.uid()) and (public.is_verified_hr() or public.is_admin()));
drop policy if exists interviews_participant_update on public.interviews;
create policy interviews_participant_update on public.interviews for update to authenticated
  using ((select auth.uid()) in (student_id, hr_user_id) or public.is_admin())
  with check ((select auth.uid()) in (student_id, hr_user_id) or public.is_admin());

-- notifications
drop policy if exists notif_owner_select on public.notifications;
create policy notif_owner_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists notif_owner_update on public.notifications;
create policy notif_owner_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

commit;
