-- ============================================================================
-- 0001_schema.sql — tables, enums, indexes
--
-- Design note: the player table is SPLIT in two.
--   players        — public-safe columns only. Realtime-enabled, readable by
--                    every member of the room.
--   player_secrets — the role. Readable only by its owner, never published to
--                    Realtime.
--
-- This is deliberate. Postgres RLS is row-level, not column-level, so a single
-- `players` table containing `role` could never be safely exposed to Realtime
-- for the lobby player list. Splitting makes role secrecy structural rather
-- than policy-dependent. See docs/GAME_DESIGN.md §2.4.
-- ============================================================================

create type room_status as enum ('lobby', 'in_progress', 'finished');

create type game_phase as enum (
  'lobby', 'role_reveal', 'night', 'day_discussion', 'day_vote', 'day_result', 'ended'
);

create type player_role as enum ('mafia', 'officer', 'doctor', 'villager');

-- 'suspect' is the villager decoy action. It is written like any other action so
-- that write traffic is indistinguishable, and discarded unread at resolution.
create type night_action_type as enum ('kill', 'protect', 'investigate', 'suspect');

create type team as enum ('town', 'mafia');

-- ---------------------------------------------------------------------------

create table rooms (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  host_player_id  uuid,
  status          room_status not null default 'lobby',
  phase           game_phase not null default 'lobby',
  day_number      int not null default 0,
  phase_ends_at   timestamptz,
  config          jsonb not null,
  winner          team,
  created_at      timestamptz not null default now()
);

comment on column rooms.phase_ends_at is
  'Single source of truth for the phase clock. Clients derive their countdown '
  'from this, never from a local timer, so a backgrounded phone recovers '
  'correctly. See docs/GAME_DESIGN.md §5.';

create table players (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references rooms(id) on delete cascade,
  user_id     uuid not null,
  nickname    text not null check (length(btrim(nickname)) between 1 and 20),
  avatar_id   int not null check (avatar_id between 1 and 20),
  is_ready    boolean not null default false,
  seat_order  int not null,
  is_alive    boolean not null default true,
  is_host     boolean not null default false,
  joined_at   timestamptz not null default now(),
  unique (room_id, user_id),
  unique (room_id, seat_order),
  unique (room_id, avatar_id)
);

alter table rooms
  add constraint rooms_host_fk
  foreign key (host_player_id) references players(id) on delete set null;

create table player_secrets (
  player_id uuid primary key references players(id) on delete cascade,
  room_id   uuid not null references rooms(id) on delete cascade,
  role      player_role not null
);

create table night_actions (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references rooms(id) on delete cascade,
  day_number       int not null,
  actor_player_id  uuid not null references players(id) on delete cascade,
  action_type      night_action_type not null,
  target_player_id uuid not null references players(id) on delete cascade,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (room_id, day_number, actor_player_id)
);

create table votes (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references rooms(id) on delete cascade,
  day_number       int not null,
  voter_player_id  uuid not null references players(id) on delete cascade,
  target_player_id uuid references players(id) on delete cascade, -- null = abstain
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (room_id, day_number, voter_player_id)
);

-- The shared public narrative. Append-only.
create table game_log (
  id         bigserial primary key,
  room_id    uuid not null references rooms(id) on delete cascade,
  day_number int not null,
  phase      game_phase not null,
  kind       text not null,
  body       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Exactly one row per living player per night, regardless of role, so that
-- every player has an identical card to open in the morning.
-- docs/GAME_DESIGN.md §2.7 rule 7.
create table private_results (
  id         bigserial primary key,
  room_id    uuid not null references rooms(id) on delete cascade,
  day_number int not null,
  player_id  uuid not null references players(id) on delete cascade,
  kind       text not null,
  body       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (room_id, day_number, player_id)
);

-- ---------------------------------------------------------------------------

create index players_room_idx          on players (room_id, seat_order);
create index players_user_idx          on players (user_id);
create index player_secrets_room_idx   on player_secrets (room_id);
create index night_actions_round_idx   on night_actions (room_id, day_number);
create index votes_round_idx           on votes (room_id, day_number);
create index game_log_room_idx         on game_log (room_id, id desc);
create index private_results_owner_idx on private_results (room_id, player_id, day_number);

-- Drives the pg_cron watchdog in 0005.
create index rooms_stale_idx on rooms (phase_ends_at)
  where status = 'in_progress';
