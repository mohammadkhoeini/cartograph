alter table public.explanations
  alter column file_id drop not null,
  add column scope text not null default 'file' check (scope in ('file', 'folder')),
  add column scope_path text not null default '';

alter table public.file_roles
  drop constraint file_roles_file_id_role_key,
  add column content_hash text not null default '',
  add column model text not null default '',
  add column cache_key text;

create unique index file_roles_organization_cache_key_unique
  on public.file_roles(organization_id, cache_key);
