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

create table if not exists users (
  id text primary key,
  name text not null,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

alter table users add column if not exists name text;

create table if not exists guest_sessions (
  id text primary key,
  upgraded_to_user_id text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table guest_sessions add column if not exists session_events jsonb;

create table if not exists conversations (
  id text primary key,
  identity_type text not null check (identity_type in ('guest', 'user')),
  user_id text references users (id) on delete cascade,
  guest_session_id text references guest_sessions (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  constraint conversations_identity_ck check (
    (identity_type = 'user' and user_id is not null and guest_session_id is null)
    or (identity_type = 'guest' and guest_session_id is not null and user_id is null)
  )
);

create unique index if not exists conversations_user_id_uq
  on conversations (user_id)
  where user_id is not null;

create unique index if not exists conversations_guest_session_id_uq
  on conversations (guest_session_id)
  where guest_session_id is not null;

create table if not exists auth_sessions (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  session_family_id text not null,
  refresh_token_hash text not null unique,
  refresh_expires_at timestamptz not null,
  replaced_at timestamptz,
  replaced_by_session_id text references auth_sessions (id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists auth_sessions_user_family_idx on auth_sessions (user_id, session_family_id);

create table if not exists conversation_messages (
  id text primary key,
  conversation_id text not null references conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  usage jsonb,
  created_at timestamptz not null default now()
);

create index if not exists conversation_messages_conversation_created_idx
  on conversation_messages (conversation_id, created_at asc);

create table if not exists ui_interaction_events (
  id text primary key,
  conversation_id text not null references conversations (id) on delete cascade,
  ui_action jsonb not null,
  input_source jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ui_interaction_events_conversation_created_idx
  on ui_interaction_events (conversation_id, created_at desc);

create table if not exists conversation_state (
  conversation_id text primary key references conversations (id) on delete cascade,
  ui_state jsonb not null,
  last_actions jsonb not null,
  last_ui_action jsonb,
  updated_at timestamptz not null default now()
);
