begin;

alter table public.document_signing_fields
  drop constraint if exists document_signing_fields_field_type_check;

alter table public.document_signing_fields
  add constraint document_signing_fields_field_type_check
  check (field_type in ('signature', 'name', 'date', 'text'));

alter table public.document_signing_fields
  add column if not exists field_value text;

alter table public.document_signing_fields
  add constraint document_signing_fields_field_value_length_check
  check (field_value is null or char_length(field_value) <= 500);

commit;
