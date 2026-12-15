-- Optional DEMO job postings seed (run ONLY after replacing <VERIFIED_HR_USER_UUID> with a real verified HR/admin UUID).
-- All seeded rows explicitly set is_demo = true so the UI renders a visible DEMO badge.

insert into public.job_postings (
  hr_user_id, company_name, title, description, location, work_mode, salary_range,
  required_skills, min_cgpa, is_demo, status
)
values
  (
    '<VERIFIED_HR_USER_UUID>'::uuid,
    'AllocIQ Demo Labs',
    'Backend Software Engineer Intern (DEMO)',
    'DEMO POSTING: Build REST APIs in Python/FastAPI, design normalized PostgreSQL schemas, write pytest suites, and containerize services with Docker.',
    'Bengaluru / Remote',
    'remote',
    'DEMO · ₹45K / mo',
    array['python', 'sql', 'postgresql', 'fastapi', 'docker', 'testing'],
    7.0,
    true,
    'open'
  ),
  (
    '<VERIFIED_HR_USER_UUID>'::uuid,
    'AllocIQ Demo Labs',
    'Frontend React & TypeScript Intern (DEMO)',
    'DEMO POSTING: Build accessible, responsive UI components in React 19, TypeScript, and Tailwind CSS with keyboard support and clean loading/error states.',
    'Hyderabad / Hybrid',
    'hybrid',
    'DEMO · ₹40K / mo',
    array['javascript', 'typescript', 'react', 'css', 'accessibility', 'git'],
    6.8,
    true,
    'open'
  )
on conflict do nothing;
