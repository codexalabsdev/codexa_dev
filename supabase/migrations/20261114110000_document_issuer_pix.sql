alter table public.workspace_document_settings
  add column if not exists issuer_pix_key text not null default '',
  add column if not exists issuer_pix_city text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workspace_document_settings_pix_key_length'
      and conrelid = 'public.workspace_document_settings'::regclass
  ) then
    alter table public.workspace_document_settings
      add constraint workspace_document_settings_pix_key_length
      check (char_length(issuer_pix_key) <= 77);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'workspace_document_settings_pix_city_length'
      and conrelid = 'public.workspace_document_settings'::regclass
  ) then
    alter table public.workspace_document_settings
      add constraint workspace_document_settings_pix_city_length
      check (char_length(issuer_pix_city) <= 80);
  end if;
end;
$$;
