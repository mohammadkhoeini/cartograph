alter table public.explanations
  add column shown_paths jsonb,
  add column shown_evidence text,
  add column prompt_version text not null default 'current-v1';

create table public.evaluation_cache (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  cache_key text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  unique (organization_id, cache_key)
);
alter table public.evaluation_cache enable row level security;
create policy "organization claim owns evaluation cache" on public.evaluation_cache
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
grant select, insert, update, delete on public.evaluation_cache to authenticated;
