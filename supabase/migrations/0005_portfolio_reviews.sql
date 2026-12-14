-- AllocIQ Career Platform — Phase 5 Migration: GitHub & Portfolio Audit History

begin;

create table if not exists public.portfolio_reviews (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  review_type    text not null check (review_type in ('github', 'portfolio')),
  target_url     text not null check (target_url ~* '^https://'),
  score          integer check (score is null or score between 0 and 100),
  summary_json   jsonb not null default '{}'::jsonb,
  findings_json  jsonb not null default '[]'::jsonb,
  ai_feedback    text,
  created_at     timestamptz not null default now()
);
create index if not exists idx_portfolio_reviews_user on public.portfolio_reviews (user_id, created_at desc);

alter table public.portfolio_reviews enable row level security;
revoke all on public.portfolio_reviews from anon, authenticated;
grant select, insert, delete on public.portfolio_reviews to authenticated;

drop policy if exists pr_owner_all on public.portfolio_reviews;
create policy pr_owner_all on public.portfolio_reviews
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

commit;
