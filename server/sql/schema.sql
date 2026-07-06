create extension if not exists vector;

create table if not exists vehicle_catalog (
  id text primary key,
  year integer not null,
  model text not null,
  category text not null,
  powertrain text not null,
  msrp integer not null,
  shown_price integer not null,
  href text not null,
  blurb text not null,
  color text not null,
  awards jsonb,
  faqs jsonb,
  safety_features jsonb,
  hybrid_advantages jsonb,
  electric_advantages jsonb,
  trims jsonb,
  source_image_url text,
  search_document text not null,
  embedding vector(__EMBEDDING_DIMENSIONS__) not null,
  raw_payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vehicle_catalog_category_idx on vehicle_catalog (category);
create index if not exists vehicle_catalog_msrp_idx on vehicle_catalog (msrp);
create index if not exists vehicle_catalog_embedding_idx
  on vehicle_catalog using ivfflat (embedding vector_cosine_ops)
  with (lists = 50);
