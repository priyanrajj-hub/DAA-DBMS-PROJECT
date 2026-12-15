-- AllocIQ Career Platform — Security Advisor Hardening: Revoke anon/public EXECUTE on SECURITY DEFINER functions
-- Supabase default privileges grant EXECUTE to anon/authenticated on public functions; explicitly revoke anon (and authenticated on trigger handle_new_user).

begin;

revoke execute on function public.current_user_role() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_verified_hr(uuid) from public, anon;
revoke execute on function public.can_message_pair(uuid, uuid) from public, anon;
revoke execute on function public.is_job_owner(uuid) from public, anon;
revoke execute on function public.is_hr_for_application(uuid) from public, anon;
revoke execute on function public.has_student_applied_to_hr(uuid) from public, anon;
revoke execute on function public.can_hr_read_resume(uuid) from public, anon;
revoke execute on function public.request_hr_verification(text) from public, anon;
revoke execute on function public.admin_set_user_role(uuid, public.user_role, public.hr_verification_status) from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.consume_rate_limit(text, text, integer, integer) from public, anon, authenticated;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_verified_hr(uuid) to authenticated;
grant execute on function public.can_message_pair(uuid, uuid) to authenticated;
grant execute on function public.is_job_owner(uuid) to authenticated;
grant execute on function public.is_hr_for_application(uuid) to authenticated;
grant execute on function public.has_student_applied_to_hr(uuid) to authenticated;
grant execute on function public.can_hr_read_resume(uuid) to authenticated;
grant execute on function public.request_hr_verification(text) to authenticated;
grant execute on function public.admin_set_user_role(uuid, public.user_role, public.hr_verification_status) to authenticated, service_role;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;

commit;
