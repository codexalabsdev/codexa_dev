begin;

alter table public.document_signers
  add column if not exists signature_storage_path text;

create or replace function public.create_multi_document_signing_process(
  p_process_id uuid,
  p_title text,
  p_source_document_id uuid,
  p_storage_path text,
  p_original_sha256 text,
  p_page_count integer,
  p_actor_id uuid,
  p_signers jsonb,
  p_file_name text,
  p_ip_address inet,
  p_user_agent text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_signer_count integer;
begin
  if p_original_sha256 !~ '^[a-f0-9]{64}$' or p_page_count < 1 or p_page_count > 500
    or char_length(btrim(p_title)) < 2 or char_length(btrim(p_title)) > 160
    or jsonb_typeof(p_signers) <> 'array' then
    raise exception 'invalid signing process' using errcode = '22023';
  end if;

  select count(*) into v_signer_count from jsonb_array_elements(p_signers);
  if v_signer_count < 1 or v_signer_count > 20
    or (select count(distinct value->>'user_id') from jsonb_array_elements(p_signers)) <> v_signer_count
    or not exists (select 1 from jsonb_array_elements(p_signers) entry where entry->>'user_id' = p_actor_id::text) then
    raise exception 'invalid or duplicate signers' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_signers) as requested(user_id uuid, signing_order integer)
    left join public.team_members member on member.user_id = requested.user_id
    where requested.user_id is null or requested.signing_order is null or requested.signing_order < 1
      or member.user_id is null or lower(trim(coalesce(member.status, ''))) not in ('active', 'ativo', 'enabled', 'habilitado')
  ) then
    raise exception 'all signers must be active team members' using errcode = '42501';
  end if;

  insert into public.document_signing_processes
    (id, title, source_document_id, status, original_storage_path, original_sha256, page_count, created_by)
  values (p_process_id, btrim(p_title), p_source_document_id, 'draft', p_storage_path, p_original_sha256, p_page_count, p_actor_id);

  insert into public.document_signers (process_id, user_id, full_name, email, signer_type, signing_order)
  select p_process_id, member.user_id, left(btrim(member.full_name), 160), lower(btrim(member.email)), 'internal', requested.signing_order
  from jsonb_to_recordset(p_signers) as requested(user_id uuid, signing_order integer)
  join public.team_members member on member.user_id = requested.user_id
  order by requested.signing_order;

  insert into public.document_signing_fields
    (process_id, signer_id, page_number, x_percent, y_percent, width_percent, height_percent)
  select p_process_id, signer.id, p_page_count, 8, greatest(10, 78 - ((signer.signing_order - 1) * 13)), 42, 12
  from public.document_signers signer where signer.process_id = p_process_id;

  insert into public.document_signing_events (process_id, actor_id, event_type, event_data, ip_address, user_agent)
  values (p_process_id, p_actor_id, 'uploaded',
    jsonb_build_object('original_sha256', p_original_sha256, 'page_count', p_page_count, 'file_name', p_file_name, 'signer_count', v_signer_count),
    p_ip_address, p_user_agent);

  return p_process_id;
end;
$$;

create unique index if not exists document_signers_process_order_unique
  on public.document_signers (process_id, signing_order);

create or replace function public.record_document_signature_step(
  p_process_id uuid,
  p_signer_id uuid,
  p_actor_id uuid,
  p_signature_storage_path text,
  p_consent_text text,
  p_signature_type text,
  p_ip_address inet,
  p_user_agent text,
  p_timezone text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_signer public.document_signers%rowtype;
begin
  if p_signature_type not in ('drawn', 'typed')
    or p_consent_text <> 'Declaro que li e concordo com o conteúdo deste documento e confirmo minha assinatura eletrônica.'
    or p_signature_storage_path not like 'document-signatures/' || p_process_id::text || '/signers/%/signature.png' then
    raise exception 'invalid signature evidence' using errcode = '22023';
  end if;

  select signer.* into v_signer
  from public.document_signers signer
  join public.document_signing_processes process on process.id = signer.process_id
  where signer.id = p_signer_id and signer.process_id = p_process_id
    and signer.user_id = p_actor_id and signer.status = 'pending'
    and process.status in ('draft', 'partially_signed')
  for update of signer;
  if not found then raise exception 'signer is not authorized or already completed' using errcode = '42501'; end if;

  if exists (select 1 from public.document_signers earlier where earlier.process_id = p_process_id and earlier.signing_order < v_signer.signing_order and earlier.status <> 'signed') then
    raise exception 'signers must complete in order' using errcode = '42501';
  end if;
  if not exists (select 1 from public.document_signers later where later.process_id = p_process_id and later.signing_order > v_signer.signing_order and later.status = 'pending') then
    raise exception 'last signer must finalize the PDF' using errcode = '22023';
  end if;

  update public.document_signers
  set status = 'signed', signed_at = now(), authentication_method = 'authenticated-session',
      consent_text = p_consent_text, signature_storage_path = p_signature_storage_path
  where id = p_signer_id and status = 'pending';
  if not found then raise exception 'signer already completed' using errcode = '40001'; end if;

  update public.document_signing_fields set status = 'filled'
  where process_id = p_process_id and signer_id = p_signer_id and field_type = 'signature';
  if not found then raise exception 'signature field is missing' using errcode = '22023'; end if;

  update public.document_signing_processes set status = 'partially_signed', updated_at = now()
  where id = p_process_id and status in ('draft', 'partially_signed');
  if not found then raise exception 'process is not accepting signatures' using errcode = '40001'; end if;

  insert into public.document_signing_events (process_id, signer_id, actor_id, event_type, event_data, ip_address, user_agent)
  values
    (p_process_id, p_signer_id, p_actor_id, 'authenticated', jsonb_build_object('method', 'authenticated-session'), p_ip_address, p_user_agent),
    (p_process_id, p_signer_id, p_actor_id, 'signed', jsonb_build_object('consent_text', p_consent_text, 'signature_type', p_signature_type, 'timezone', p_timezone), p_ip_address, p_user_agent);
  return true;
end;
$$;

create or replace function public.finalize_multi_document_signature(
  p_process_id uuid,
  p_signer_id uuid,
  p_actor_id uuid,
  p_signature_storage_path text,
  p_final_storage_path text,
  p_final_sha256 text,
  p_consent_text text,
  p_signature_type text,
  p_ip_address inet,
  p_user_agent text,
  p_timezone text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_signer public.document_signers%rowtype;
  v_now timestamptz := now();
begin
  if p_final_sha256 !~ '^[a-f0-9]{64}$'
    or p_signature_type not in ('drawn', 'typed')
    or p_consent_text <> 'Declaro que li e concordo com o conteúdo deste documento e confirmo minha assinatura eletrônica.'
    or p_signature_storage_path not like 'document-signatures/' || p_process_id::text || '/signers/%/signature.png'
    or p_final_storage_path <> 'document-signatures/' || p_process_id::text || '/signed.pdf' then
    raise exception 'invalid signature evidence' using errcode = '22023';
  end if;

  select signer.* into v_signer
  from public.document_signers signer
  join public.document_signing_processes process on process.id = signer.process_id
  where signer.id = p_signer_id and signer.process_id = p_process_id
    and signer.user_id = p_actor_id and signer.status = 'pending'
    and process.status in ('draft', 'partially_signed')
  for update of signer;
  if not found then raise exception 'signer is not authorized or already completed' using errcode = '42501'; end if;

  if exists (select 1 from public.document_signers other_signer where other_signer.process_id = p_process_id and other_signer.id <> p_signer_id and other_signer.status <> 'signed')
    or exists (select 1 from public.document_signers earlier where earlier.process_id = p_process_id and earlier.signing_order < v_signer.signing_order and earlier.status <> 'signed') then
    raise exception 'all other signers must complete before finalization' using errcode = '42501';
  end if;

  update public.document_signers
  set status = 'signed', signed_at = v_now, authentication_method = 'authenticated-session',
      consent_text = p_consent_text, signature_storage_path = p_signature_storage_path
  where id = p_signer_id and status = 'pending';
  if not found then raise exception 'signer already completed' using errcode = '40001'; end if;

  update public.document_signing_fields set status = 'filled'
  where process_id = p_process_id and signer_id = p_signer_id and field_type = 'signature';
  if not found then raise exception 'signature field is missing' using errcode = '22023'; end if;

  update public.document_signing_processes
  set status = 'signed', final_storage_path = p_final_storage_path,
      final_sha256 = p_final_sha256, signed_at = v_now, updated_at = v_now
  where id = p_process_id and status in ('draft', 'partially_signed');
  if not found then raise exception 'process changed while signing' using errcode = '40001'; end if;

  insert into public.document_signing_events (process_id, signer_id, actor_id, event_type, event_data, ip_address, user_agent)
  values
    (p_process_id, p_signer_id, p_actor_id, 'authenticated', jsonb_build_object('method', 'authenticated-session'), p_ip_address, p_user_agent),
    (p_process_id, p_signer_id, p_actor_id, 'signed', jsonb_build_object('consent_text', p_consent_text, 'signature_type', p_signature_type, 'final_sha256', p_final_sha256, 'timezone', p_timezone), p_ip_address, p_user_agent),
    (p_process_id, p_signer_id, p_actor_id, 'finalized', jsonb_build_object('final_sha256', p_final_sha256), p_ip_address, p_user_agent);
  return true;
end;
$$;

create or replace function public.prepare_multi_document_signing_field(
  p_process_id uuid, p_signer_id uuid, p_actor_id uuid, p_page_number integer,
  p_x_percent numeric, p_y_percent numeric, p_width_percent numeric, p_height_percent numeric,
  p_ip_address inet, p_user_agent text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_page_count integer;
begin
  if p_page_number < 1 or p_x_percent < 0 or p_y_percent < 0 or p_width_percent < 1 or p_height_percent < 1
    or p_x_percent + p_width_percent > 100 or p_y_percent + p_height_percent > 100 then
    raise exception 'invalid signature field coordinates' using errcode = '22023';
  end if;
  select process.page_count into v_page_count
  from public.document_signing_processes process
  where process.id = p_process_id and process.status = 'draft'
    and (process.created_by = p_actor_id or exists (
      select 1 from public.document_signers own_signer
      where own_signer.process_id = process.id and own_signer.id = p_signer_id and own_signer.user_id = p_actor_id
    ));
  if v_page_count is null or p_page_number > v_page_count then
    raise exception 'process, signer, or page is not available' using errcode = '42501';
  end if;
  if not exists (select 1 from public.document_signers signer where signer.id = p_signer_id and signer.process_id = p_process_id and signer.status = 'pending') then
    raise exception 'signer is not available' using errcode = '42501';
  end if;
  update public.document_signing_fields
  set page_number = p_page_number, x_percent = p_x_percent, y_percent = p_y_percent,
      width_percent = p_width_percent, height_percent = p_height_percent
  where process_id = p_process_id and signer_id = p_signer_id and field_type = 'signature';
  if not found then raise exception 'signature field is missing' using errcode = '22023'; end if;
  insert into public.document_signing_events (process_id, signer_id, actor_id, event_type, event_data, ip_address, user_agent)
  values (p_process_id, p_signer_id, p_actor_id, 'prepared',
    jsonb_build_object('page_number', p_page_number, 'x_percent', p_x_percent, 'y_percent', p_y_percent,
      'width_percent', p_width_percent, 'height_percent', p_height_percent), p_ip_address, p_user_agent);
  return true;
end;
$$;

revoke all on function public.create_multi_document_signing_process(uuid, text, uuid, text, text, integer, uuid, jsonb, text, inet, text) from public, anon, authenticated;
revoke all on function public.record_document_signature_step(uuid, uuid, uuid, text, text, text, inet, text, text) from public, anon, authenticated;
revoke all on function public.finalize_multi_document_signature(uuid, uuid, uuid, text, text, text, text, text, inet, text, text) from public, anon, authenticated;
revoke all on function public.prepare_multi_document_signing_field(uuid, uuid, uuid, integer, numeric, numeric, numeric, numeric, inet, text) from public, anon, authenticated;
grant execute on function public.create_multi_document_signing_process(uuid, text, uuid, text, text, integer, uuid, jsonb, text, inet, text) to service_role;
grant execute on function public.record_document_signature_step(uuid, uuid, uuid, text, text, text, inet, text, text) to service_role;
grant execute on function public.finalize_multi_document_signature(uuid, uuid, uuid, text, text, text, text, text, inet, text, text) to service_role;
grant execute on function public.prepare_multi_document_signing_field(uuid, uuid, uuid, integer, numeric, numeric, numeric, numeric, inet, text) to service_role;

commit;
