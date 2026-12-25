begin;

drop trigger if exists role_permissions_admin_only_client_codes
  on public.role_permissions;
drop trigger if exists member_permission_admin_only_client_codes
  on public.workspace_member_permission_overrides;

commit;
