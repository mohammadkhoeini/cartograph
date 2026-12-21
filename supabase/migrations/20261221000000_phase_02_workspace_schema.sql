create table public.organizations (
  id text primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  name text not null,
  repository_url text not null,
  created_at timestamptz not null default now(),
  unique (id, organization_id)
);

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  status text not null check (status in ('queued', 'running', 'complete', 'failed')),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  path text not null,
  language text,
  created_at timestamptz not null default now(),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade,
  unique (id, organization_id),
  unique (id, organization_id, project_id)
);

create table public.edges (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  source_file_id uuid not null,
  target_file_id uuid not null,
  kind text not null,
  created_at timestamptz not null default now(),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade,
  foreign key (source_file_id, organization_id, project_id) references public.files(id, organization_id, project_id) on delete cascade,
  foreign key (target_file_id, organization_id, project_id) references public.files(id, organization_id, project_id) on delete cascade
);

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  file_id uuid not null,
  method text not null,
  path text not null,
  created_at timestamptz not null default now(),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade,
  foreign key (file_id, organization_id, project_id) references public.files(id, organization_id, project_id) on delete cascade
);

create table public.explanations (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  file_id uuid not null,
  content text not null,
  cache_key text not null,
  created_at timestamptz not null default now(),
  foreign key (file_id, organization_id) references public.files(id, organization_id) on delete cascade,
  unique (organization_id, cache_key)
);

create table public.file_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  file_id uuid not null,
  role text not null,
  created_at timestamptz not null default now(),
  foreign key (file_id, organization_id) references public.files(id, organization_id) on delete cascade,
  unique (file_id, role)
);

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  content text not null,
  created_at timestamptz not null default now(),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

alter table public.organizations enable row level security;
alter table public.projects enable row level security;
alter table public.analyses enable row level security;
alter table public.files enable row level security;
alter table public.edges enable row level security;
alter table public.routes enable row level security;
alter table public.explanations enable row level security;
alter table public.file_roles enable row level security;
alter table public.insights enable row level security;

create policy "organization members read organization" on public.organizations
  for select to authenticated
  using (id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization members register organization" on public.organizations
  for insert to authenticated
  with check (id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization members update organization" on public.organizations
  for update to authenticated
  using (id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization admins delete organization" on public.organizations
  for delete to authenticated
  using (
    id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id'))
    and (
      (select auth.jwt() ->> 'org_role') = 'org:admin'
      or (select auth.jwt() -> 'o' ->> 'rol') = 'admin'
    )
  );

create policy "organization claim owns projects" on public.projects
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns analyses" on public.analyses
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns files" on public.files
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns edges" on public.edges
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns routes" on public.routes
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns explanations" on public.explanations
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns file roles" on public.file_roles
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));
create policy "organization claim owns insights" on public.insights
  for all to authenticated
  using (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  with check (organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')));

grant select, insert, update, delete on public.organizations, public.projects, public.analyses,
  public.files, public.edges, public.routes, public.explanations, public.file_roles, public.insights
  to authenticated;
revoke all on public.organizations, public.projects, public.analyses, public.files, public.edges,
  public.routes, public.explanations, public.file_roles, public.insights from anon;

insert into public.organizations (id, name) values
  ('org_3NmHtkZrr8ug15iByj8cFCePkji', 'Cartograph Demo Alpha'),
  ('org_3NmHtiSJcrCodgTwzmKcqQuuIQ9', 'Cartograph Demo Beta');

insert into public.projects (id, organization_id, name, repository_url) values
  ('00000000-0000-4000-8000-000000000001', 'org_3NmHtkZrr8ug15iByj8cFCePkji', 'Frontend', 'https://github.com/cartograph/demo-frontend'),
  ('00000000-0000-4000-8000-000000000002', 'org_3NmHtiSJcrCodgTwzmKcqQuuIQ9', 'API', 'https://github.com/cartograph/demo-api');

insert into public.analyses (organization_id, project_id, status, started_at, completed_at, created_at) values
  ('org_3NmHtkZrr8ug15iByj8cFCePkji', '00000000-0000-4000-8000-000000000001', 'complete', now() - interval '12 minutes', now() - interval '10 minutes', now() - interval '12 minutes'),
  ('org_3NmHtiSJcrCodgTwzmKcqQuuIQ9', '00000000-0000-4000-8000-000000000002', 'running', now() - interval '2 minutes', null, now() - interval '2 minutes');
