-- Scraper migration: change tracking on vehicle_catalog, a vehicle_offers table
-- and a scrape_runs audit table. Fully idempotent so it is safe to run on every
-- scrape and also from server/sql/schema.sql at API startup.
-- __EMBEDDING_DIMENSIONS__ is substituted at runtime (see EMBEDDING_DIMENSIONS).

create extension if not exists vector;

-- Databases created by an older schema.sql lack these columns; `create table if not
-- exists` never adds them, so add them here (nullable, the scraper fills them).
alter table vehicle_catalog
  add column if not exists shown_price integer,
  add column if not exists blurb text,
  add column if not exists color text,
  add column if not exists awards jsonb,
  add column if not exists faqs jsonb,
  add column if not exists safety_features jsonb,
  add column if not exists hybrid_advantages jsonb,
  add column if not exists electric_advantages jsonb,
  add column if not exists trims jsonb,
  add column if not exists source_image_url text,
  add column if not exists search_document text,
  add column if not exists raw_payload jsonb;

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

-- Homepage hero carousel slides (no embeddings: display content only).
create table if not exists hero_slides (
  id text primary key,
  position integer not null,
  variant text not null,
  eyebrow text,
  headline text,
  subhead text,
  body text,
  offers jsonb not null default '[]'::jsonb,
  cta_label text,
  cta_href text,
  desktop_image_url text not null,
  mobile_image_url text,
  legal text,
  source_url text not null,
  content_hash text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_updated timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists hero_slides_active_position_idx
  on hero_slides (position)
  where is_active;

create table if not exists scrape_runs (
  id bigserial primary key,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  status text not null check (status in ('success', 'failed', 'aborted')),
  summary jsonb not null
);

