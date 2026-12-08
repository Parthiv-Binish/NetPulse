alter table public.incidents add column if not exists last_notified_at timestamptz;
create index if not exists incidents_last_notified_idx on public.incidents(last_notified_at) where status in ('open','acknowledged');
