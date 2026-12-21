alter table public.projects add constraint projects_organization_repository_unique unique (organization_id, repository_url);
alter table public.analyses
  add column stage text not null default 'queued' check (stage in ('queued','fetching','selecting','parsing','storing','complete','failed')),
  add column stage_message text not null default 'Waiting to start',
  add column commit_sha text,
  add column coverage jsonb,
  add column failure_stage text,
  add column failure_reason text;
alter table public.files
  add column analysis_id uuid references public.analyses(id) on delete cascade,
  add column folder text not null default '.', add column lines integer not null default 0,
  add column content_hash text, add column module_kind text not null default 'script',
  add column role text, add column fan_in integer not null default 0, add column fan_out integer not null default 0;
alter table public.edges add column analysis_id uuid references public.analyses(id) on delete cascade;
create unique index files_analysis_path_unique on public.files(analysis_id, path);
create unique index edges_analysis_pair_unique on public.edges(analysis_id, source_file_id, target_file_id);
create table public.analysis_channels (
  analysis_id uuid primary key references public.analyses(id) on delete cascade,
  topic text not null unique
);
alter table public.analysis_channels enable row level security;
create policy "organization members read analysis channels" on public.analysis_channels for select to authenticated
  using (exists (select 1 from public.analyses a where a.id = analysis_id));
create policy "organization members register own analysis channels" on public.analysis_channels for insert to authenticated
  with check (exists (
    select 1 from public.analyses a
    where a.id = analysis_id
      and a.organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id'))
  ));
grant select, insert, update, delete on public.analysis_channels to authenticated;
create policy "organization members receive own analysis progress" on realtime.messages
  for select to authenticated using (
    exists (select 1 from public.analysis_channels c join public.analyses a on a.id = c.analysis_id
      where c.topic = realtime.topic() and a.organization_id = (select coalesce(auth.jwt() ->> 'org_id', auth.jwt() -> 'o' ->> 'id')))
  );
create function public.broadcast_analysis_stage() returns trigger language plpgsql security invoker as $$
declare channel_topic text;
begin
  select topic into channel_topic from public.analysis_channels where analysis_id = new.id;
  if channel_topic is not null then
    perform realtime.send(jsonb_build_object('stage', new.stage, 'message', new.stage_message), 'stage', channel_topic, true);
  end if;
  return new;
end;
$$;
create trigger analyses_stage_broadcast after update of stage, stage_message on public.analyses
  for each row when (old.stage is distinct from new.stage or old.stage_message is distinct from new.stage_message)
  execute function public.broadcast_analysis_stage();
