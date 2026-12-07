create table if not exists public.landing_portfolio_settings (
  id smallint primary key default 1 check (id = 1),
  projects jsonb not null default '[]'::jsonb check (jsonb_typeof(projects) = 'array'),
  updated_at timestamptz not null default now()
);

insert into public.landing_portfolio_settings (id, projects)
values (1, '[]'::jsonb)
on conflict (id) do nothing;

alter table public.landing_portfolio_settings enable row level security;

revoke all on table public.landing_portfolio_settings from public, anon, authenticated;
grant select on table public.landing_portfolio_settings to anon, authenticated;
grant insert, update on table public.landing_portfolio_settings to authenticated;

drop policy if exists landing_portfolio_settings_public_read on public.landing_portfolio_settings;
create policy landing_portfolio_settings_public_read
  on public.landing_portfolio_settings for select
  to anon, authenticated
  using (true);

drop policy if exists landing_portfolio_settings_insert on public.landing_portfolio_settings;
create policy landing_portfolio_settings_insert
  on public.landing_portfolio_settings for insert
  to authenticated
  with check (public.has_workspace_permission('settings', 'update'));

drop policy if exists landing_portfolio_settings_update on public.landing_portfolio_settings;
create policy landing_portfolio_settings_update
  on public.landing_portfolio_settings for update
  to authenticated
  using (public.has_workspace_permission('settings', 'update'))
  with check (public.has_workspace_permission('settings', 'update'));
