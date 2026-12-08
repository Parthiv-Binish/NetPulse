alter table public.device_tag_assignments add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists device_tag_assignments_id_uidx on public.device_tag_assignments(id);
