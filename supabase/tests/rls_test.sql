-- AllocIQ Career Platform — Phase 1 RLS & RBAC Verification Script
-- Runs inside a transaction and rolls back all fixture rows automatically at the end.
-- Execute in Supabase SQL Editor or via: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql

begin;

do $$
declare
  v_student_a   uuid := '11111111-1111-4111-8111-111111111111';
  v_student_b   uuid := '22222222-2222-4222-8222-222222222222';
  v_hr_verified uuid := '33333333-3333-4333-8333-333333333333';
  v_hr_pending  uuid := '44444444-4444-4444-8444-444444444444';
  v_admin       uuid := '55555555-5555-4555-8555-555555555555';
  v_count       integer;
  v_blocked     boolean;
  v_allowed     boolean;
  v_remaining   integer;
  v_reset       timestamptz;
begin
  -- Seed test auth users (minimal columns compatible with Supabase auth.users)
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_student_a,   'student_a@test.local',   'authenticated', 'authenticated', '{"full_name":"Student A"}'),
    (v_student_b,   'student_b@test.local',   'authenticated', 'authenticated', '{"full_name":"Student B"}'),
    (v_hr_verified, 'hr_ok@test.local',       'authenticated', 'authenticated', '{"full_name":"Verified HR"}'),
    (v_hr_pending,  'hr_pend@test.local',     'authenticated', 'authenticated', '{"full_name":"Pending HR"}'),
    (v_admin,       'admin@test.local',       'authenticated', 'authenticated', '{"full_name":"Admin User"}')
  on conflict (id) do nothing;

  -- Ensure profiles exist and promote verified HR + admin using privileged owner role
  perform set_config('app.allow_role_change', 'true', true);
  insert into public.profiles (id, role, hr_status, full_name, company_name)
  values
    (v_student_a,   'student', 'none',     'Student A',   ''),
    (v_student_b,   'student', 'none',     'Student B',   ''),
    (v_hr_verified, 'hr',      'verified', 'Verified HR', 'Acme Corp'),
    (v_hr_pending,  'student', 'pending',  'Pending HR',  'Unverified Inc'),
    (v_admin,       'admin',   'none',     'Admin User',  '')
  on conflict (id) do update
    set role = excluded.role,
        hr_status = excluded.hr_status,
        full_name = excluded.full_name,
        company_name = excluded.company_name;

  perform set_config('app.allow_role_change', '', true);

  -- Test rate-limit RPC while privileged
  select allowed, remaining, reset_at into v_allowed, v_remaining, v_reset
    from public.consume_rate_limit(v_student_a::text, 'test_bucket', 2, 60);
  assert v_allowed = true and v_remaining = 1, 'Expected 1st rate-limit call allowed';

  select allowed, remaining, reset_at into v_allowed, v_remaining, v_reset
    from public.consume_rate_limit(v_student_a::text, 'test_bucket', 2, 60);
  assert v_allowed = true and v_remaining = 0, 'Expected 2nd rate-limit call allowed';

  select allowed, remaining, reset_at into v_allowed, v_remaining, v_reset
    from public.consume_rate_limit(v_student_a::text, 'test_bucket', 2, 60);
  assert v_allowed = false and v_remaining = 0, 'Expected 3rd rate-limit call denied';

  -- Impersonate Student A
  perform set_config('request.jwt.claim.sub', v_student_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 1) Student A can see own profile + verified HR, NOT Student B or Pending HR
  select count(*) into v_count from public.profiles where id = v_student_b;
  assert v_count = 0, 'RLS FAIL: Student A must not read Student B profile';

  select count(*) into v_count from public.profiles where id = v_hr_pending;
  assert v_count = 0, 'RLS FAIL: Student A must not read pending HR profile';

  select count(*) into v_count from public.profiles where id in (v_student_a, v_hr_verified);
  assert v_count = 2, 'RLS FAIL: Student A must read self and verified HR';

  -- 2) Student A cannot update Student B's profile
  update public.profiles set headline = 'hacked' where id = v_student_b;
  get diagnostics v_count = row_count;
  assert v_count = 0, 'RLS FAIL: Student A updated Student B profile';

  -- 3) Student A cannot self-promote to HR or admin
  v_blocked := false;
  begin
    update public.profiles set role = 'admin' where id = v_student_a;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  assert v_blocked, 'RBAC FAIL: Student A escalated role via UPDATE';

  v_blocked := false;
  begin
    perform public.admin_set_user_role(v_student_a, 'hr', 'verified');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  assert v_blocked, 'RBAC FAIL: Student A executed admin_set_user_role';

  -- 4) Student A cannot message Student B directly or self-message
  v_blocked := false;
  begin
    insert into public.messages (sender, recipient, body) values (v_student_a, v_student_b, 'hi');
  exception when insufficient_privilege or check_violation then
    v_blocked := true;
  end;
  assert v_blocked, 'RLS FAIL: Student A messaged Student B directly';

  -- 5) Student A CAN message verified HR
  insert into public.messages (sender, recipient, body) values (v_student_a, v_hr_verified, 'Hello HR');

  -- 6) Student A cannot call consume_rate_limit or read career_audit_log
  v_blocked := false;
  begin
    perform public.consume_rate_limit(v_student_a::text, 'test_bucket', 999, 1);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  assert v_blocked, 'RBAC FAIL: Student A called consume_rate_limit';

  select count(*) into v_count from public.career_audit_log;
  assert v_count = 0, 'RLS FAIL: Student A read audit log';

  -- Impersonate Student B: cannot read Student A <-> Verified HR messages
  perform set_config('request.jwt.claim.sub', v_student_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_student_b::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.messages;
  assert v_count = 0, 'RLS FAIL: Student B read another student messages';

  -- Impersonate Admin: can read all profiles and promote Pending HR
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.profiles where id in (v_student_a, v_student_b, v_hr_verified, v_hr_pending, v_admin);
  assert v_count = 5, 'RLS FAIL: Admin must see all profiles';

  perform public.admin_set_user_role(v_hr_pending, 'hr', 'verified');
  select count(*) into v_count from public.profiles where id = v_hr_pending and role = 'hr' and hr_status = 'verified';
  assert v_count = 1, 'RBAC FAIL: Admin could not verify HR user';

  select count(*) into v_count from public.career_audit_log where action = 'SET_USER_ROLE' and entity_id = v_hr_pending::text;
  assert v_count = 1, 'AUDIT FAIL: admin_set_user_role did not record audit log';

  -- Phase 2 RLS checks (if migration 0002 applied)
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'resumes') then
    perform set_config('request.jwt.claim.sub', v_student_a::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
    insert into public.student_profiles (user_id, branch, degree) values (v_student_a, 'CSE', 'B.Tech');
    insert into public.resumes (user_id, version, storage_path, file_name, mime_type, size_bytes, sha256, is_active)
      values (v_student_a, 1, v_student_a::text || '/a.pdf', 'a.pdf', 'application/pdf', 1024, repeat('a', 64), true);

    perform set_config('request.jwt.claim.sub', v_student_b::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_student_b::text, 'role', 'authenticated')::text, true);
    select count(*) into v_count from public.student_profiles where user_id = v_student_a;
    assert v_count = 0, 'RLS FAIL: Student B read Student A student_profile';
    select count(*) into v_count from public.resumes where user_id = v_student_a;
    assert v_count = 0, 'RLS FAIL: Student B read Student A resumes';
  end if;

  -- Phase 6 RLS checks (if migration 0006 applied)
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'hr_private_notes') then
    declare
      v_job_id uuid;
      v_app_id uuid;
    begin
      perform set_config('request.jwt.claim.sub', v_hr_verified::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_hr_verified::text, 'role', 'authenticated')::text, true);
      insert into public.job_postings (hr_user_id, company_name, title, description, required_skills, status)
        values (v_hr_verified, 'Acme Corp', 'Backend Intern', 'Build FastAPI APIs and SQL schemas.', array['python','sql'], 'open')
        returning id into v_job_id;

      perform set_config('request.jwt.claim.sub', v_student_a::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
      insert into public.applications (job_id, student_id, status, match_score)
        values (v_job_id, v_student_a, 'applied', 80)
        returning id into v_app_id;

      perform set_config('request.jwt.claim.sub', v_hr_verified::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_hr_verified::text, 'role', 'authenticated')::text, true);
      insert into public.hr_private_notes (application_id, hr_user_id, note)
        values (v_app_id, v_hr_verified, 'Strong API design; invite to screen.');

      perform set_config('request.jwt.claim.sub', v_student_a::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
      select count(*) into v_count from public.hr_private_notes;
      assert v_count = 0, 'RLS FAIL: Student A read HR private notes';

      perform set_config('request.jwt.claim.sub', v_student_b::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_b::text, 'role', 'authenticated')::text, true);
      select count(*) into v_count from public.applications;
      assert v_count = 0, 'RLS FAIL: Student B read Student A application';
    end;
  end if;

  -- Phase 7 RLS checks (if migration 0007 applied)
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'blocked_users') then
    perform set_config('request.jwt.claim.sub', v_student_a::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
    insert into public.blocked_users (blocker_id, blocked_id) values (v_student_a, v_hr_verified);

    v_blocked := false;
    begin
      insert into public.messages (sender, recipient, body) values (v_student_a, v_hr_verified, 'Should fail');
    exception when insufficient_privilege or check_violation then
      v_blocked := true;
    end;
    assert v_blocked, 'RLS FAIL: Blocked pair was allowed to send message';
  end if;

  -- Phase 9 RLS checks (if migration 0008 applied): opt-in HR resume read strictly per application
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'can_hr_read_resume')
     and exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'applications') then
    declare
      v_resume_id uuid;
      v_job_id uuid;
      v_hr_other uuid := '66666666-6666-4666-8666-666666666666';
    begin
      reset role;
      insert into auth.users (id, email, aud, role, raw_user_meta_data)
        values (v_hr_other, 'hr_other@test.local', 'authenticated', 'authenticated', '{"full_name":"Other HR"}')
        on conflict (id) do nothing;
      perform set_config('app.allow_role_change', 'true', true);
      insert into public.profiles (id, role, hr_status, full_name, company_name)
        values (v_hr_other, 'hr', 'verified', 'Other HR', 'Other Corp')
        on conflict (id) do update set role = 'hr', hr_status = 'verified';
      perform set_config('app.allow_role_change', '', true);

      set local role authenticated;
      perform set_config('request.jwt.claim.sub', v_student_a::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
      insert into public.resumes (user_id, version, storage_path, file_name, mime_type, size_bytes, sha256, is_active)
        values (v_student_a, 2, v_student_a::text || '/optin.pdf', 'optin.pdf', 'application/pdf', 2048, repeat('b', 64), false)
        returning id into v_resume_id;

      perform set_config('request.jwt.claim.sub', v_hr_verified::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_hr_verified::text, 'role', 'authenticated')::text, true);
      insert into public.job_postings (hr_user_id, company_name, title, description, required_skills, status)
        values (v_hr_verified, 'Acme Corp', 'Data Intern', 'Opt-in resume check posting.', array['sql'], 'open')
        returning id into v_job_id;

      perform set_config('request.jwt.claim.sub', v_student_a::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
      insert into public.applications (job_id, student_id, resume_id, status, match_score)
        values (v_job_id, v_student_a, v_resume_id, 'applied', 75);

      -- Owning verified HR CAN read opted-in resume
      perform set_config('request.jwt.claim.sub', v_hr_verified::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_hr_verified::text, 'role', 'authenticated')::text, true);
      assert public.can_hr_read_resume(v_resume_id) = true, 'RLS FAIL: Owning HR denied opted-in resume';
      select count(*) into v_count from public.resumes where id = v_resume_id;
      assert v_count = 1, 'RLS FAIL: Owning HR could not select opted-in resume row';

      -- Unrelated verified HR CANNOT read it
      perform set_config('request.jwt.claim.sub', v_hr_other::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_hr_other::text, 'role', 'authenticated')::text, true);
      assert public.can_hr_read_resume(v_resume_id) = false, 'RLS FAIL: Unrelated HR allowed opted-in resume';
      select count(*) into v_count from public.resumes where id = v_resume_id;
      assert v_count = 0, 'RLS FAIL: Unrelated HR selected opted-in resume row';

      -- Student B CANNOT read it
      perform set_config('request.jwt.claim.sub', v_student_b::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_b::text, 'role', 'authenticated')::text, true);
      assert public.can_hr_read_resume(v_resume_id) = false, 'RLS FAIL: Student B allowed Student A resume';
      select count(*) into v_count from public.resumes where id = v_resume_id;
      assert v_count = 0, 'RLS FAIL: Student B selected Student A resume row';

      -- After Student A withdraws application, owning HR loses access
      perform set_config('request.jwt.claim.sub', v_student_a::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_student_a::text, 'role', 'authenticated')::text, true);
      update public.applications set status = 'withdrawn' where job_id = v_job_id and student_id = v_student_a;

      perform set_config('request.jwt.claim.sub', v_hr_verified::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', v_hr_verified::text, 'role', 'authenticated')::text, true);
      assert public.can_hr_read_resume(v_resume_id) = false, 'RLS FAIL: Owning HR retained access after withdrawal';
    end;
  end if;

  raise notice 'ALL PHASE 1-9 RLS & RBAC ASSERTIONS PASSED';
end $$;

rollback;
