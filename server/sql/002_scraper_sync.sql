-- Scraper migration: change tracking on vehicle_catalog, a vehicle_offers table
-- and a scrape_runs audit table. Fully idempotent so it is safe to run on every
-- scrape and also from server/sql/schema.sql at API startup.
-- __EMBEDDING_DIMENSIONS__ is substituted at runtime (see EMBEDDING_DIMENSIONS).

create extension if not exists vector;

alter table vehicle_catalog add column if not exists content_hash text;
alter table vehicle_catalog add column if not exists is_active boolean not null default true;
alter table vehicle_catalog add column if not exists last_updated timestamptz;
alter table vehicle_catalog add column if not exists last_seen_at timestamptz;
alter table vehicle_catalog add column if not exists source_url text;

create index if not exists vehicle_catalog_active_category_idx
  on vehicle_catalog (category)
  where is_active;

create table if not exists vehicle_offers (
  id text primary key,
  vehicle_id text references vehicle_catalog (id) on delete set null,
  region text not null,
  model text not null,
  model_year integer,
  variant text,
  offer_type text not null,
  title text not null,
  details text not null default '',
  amount numeric,
  apr numeric,
  term_months integer,
  monthly_payment numeric,
  due_at_signing numeric,
  valid_from date,
  valid_to date,
  image_url text,
  source_url text not null,
  search_document text not null,
  embedding vector(__EMBEDDING_DIMENSIONS__) not null,
  content_hash text not null,
  is_active boolean not null default true,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  last_updated timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists vehicle_offers_vehicle_active_idx
  on vehicle_offers (vehicle_id)
  where is_active;
create index if not exists vehicle_offers_valid_to_idx on vehicle_offers (valid_to);
create index if not exists vehicle_offers_embedding_idx
  on vehicle_offers using ivfflat (embedding vector_cosine_ops)
  with (lists = 20);

create table if not exists scrape_runs (
  id bigserial primary key,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  status text not null check (status in ('success', 'failed', 'aborted')),
  summary jsonb not null
);


select column_name, data_type
from information_schema.columns
where table_name = 'vehicle_catalog'
order by ordinal_position;