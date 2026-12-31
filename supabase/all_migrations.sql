-- ===========================================================================
-- 0001_schema.sql
-- ===========================================================================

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

-- ===========================================================================
-- 0002_helpers.sql
-- ===========================================================================

-- ============================================================================
-- 0002_helpers.sql — identity helpers, room codes, config validation
--
-- The identity helpers are SECURITY DEFINER on purpose: they are called from
-- RLS policies on `players`, and a policy on `players` that itself queries
-- `players` would recurse infinitely. SECURITY DEFINER bypasses the caller's
-- RLS and breaks the cycle.
-- ============================================================================

create or replace function is_room_member(p_room_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from players
    where room_id = p_room_id and user_id = auth.uid()
  );
$$;

create or replace function my_player_id(p_room_id uuid)
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select id from players
  where room_id = p_room_id and user_id = auth.uid();
$$;

-- Clients correct for clock skew against this once on load, then derive every
-- countdown from rooms.phase_ends_at. A phone with a wrong clock would
-- otherwise advance phases early or sit on a dead timer.
create or replace function server_now()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

-- ---------------------------------------------------------------------------
-- Room codes
--
-- Alphabet excludes O/0 and I/1 — these codes get read aloud across a table
-- and typed on a phone keyboard.
-- ---------------------------------------------------------------------------

create or replace function gen_room_code()
returns text
language plpgsql
volatile
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := '';
  i int;
begin
  for i in 1..6 loop
    result := result || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Config
--
-- Validation lives here as well as in the client (src/lib/game/config.ts).
-- The client copy is for instant feedback; this copy is the one that is
-- actually trusted. Keep the two in sync — the rules are documented in
-- docs/GAME_DESIGN.md §3.1.
-- ---------------------------------------------------------------------------

create or replace function config_error(p_config jsonb)
returns text
language plpgsql
immutable
as $$
declare
  v_total    int;
  v_mafia    int;
  v_officers int;
  v_doctors  int;
  v_villagers int;
begin
  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    return 'Missing room configuration';
  end if;

  begin
    v_total    := (p_config->>'total_players')::int;
    v_mafia    := coalesce((p_config->'roles'->>'mafia')::int, 0);
    v_officers := coalesce((p_config->'roles'->>'officer')::int, 0);
    v_doctors  := coalesce((p_config->'roles'->>'doctor')::int, 0);
  exception when others then
    return 'Malformed room configuration';
  end;

  if v_total is null or v_total < 5 or v_total > 15 then
    return 'Player count must be between 5 and 15';
  end if;
  if v_mafia < 1 then
    return 'The game needs at least one mafia';
  end if;
  if v_officers < 0 or v_doctors < 0 then
    return 'Role counts cannot be negative';
  end if;
  if v_mafia * 2 >= v_total then
    return 'Mafia must be fewer than half the players';
  end if;
  if v_officers > 2 then
    return 'At most two officers';
  end if;
  if v_doctors > 2 then
    return 'At most two doctors';
  end if;

  v_villagers := v_total - v_mafia - v_officers - v_doctors;
  if v_villagers < 1 then
    return 'The game needs at least one villager';
  end if;

  return null;
end;
$$;

-- Fills in defaults and clamps timers. Anything the client omits or sends out
-- of range is corrected here rather than rejected.
create or replace function normalize_config(p_config jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_timers jsonb := coalesce(p_config->'timers', '{}'::jsonb);
begin
  return jsonb_build_object(
    'total_players', (p_config->>'total_players')::int,
    'roles', jsonb_build_object(
      'mafia',   coalesce((p_config->'roles'->>'mafia')::int, 1),
      'officer', coalesce((p_config->'roles'->>'officer')::int, 1),
      'doctor',  coalesce((p_config->'roles'->>'doctor')::int, 1)
    ),
    'timers', jsonb_build_object(
      'role_reveal',    greatest(5,  least(60,  coalesce((v_timers->>'role_reveal')::int, 15))),
      'night',          greatest(15, least(180, coalesce((v_timers->>'night')::int, 45))),
      'day_discussion', greatest(30, least(600, coalesce((v_timers->>'day_discussion')::int, 180))),
      'day_vote',       greatest(15, least(180, coalesce((v_timers->>'day_vote')::int, 60))),
      'day_result',     greatest(5,  least(60,  coalesce((v_timers->>'day_result')::int, 15)))
    ),
    'reveal_role_on_death',     coalesce((p_config->>'reveal_role_on_death')::boolean, true),
    'secret_ballot',            coalesce((p_config->>'secret_ballot')::boolean, false),
    'doctor_can_repeat_target', coalesce((p_config->>'doctor_can_repeat_target')::boolean, false)
  );
end;
$$;

create or replace function phase_seconds(p_config jsonb, p_phase game_phase)
returns int
language sql
immutable
as $$
  select case p_phase
    when 'role_reveal'    then (p_config->'timers'->>'role_reveal')::int
    when 'night'          then (p_config->'timers'->>'night')::int
    when 'day_discussion' then (p_config->'timers'->>'day_discussion')::int
    when 'day_vote'       then (p_config->'timers'->>'day_vote')::int
    when 'day_result'     then (p_config->'timers'->>'day_result')::int
    else null
  end;
$$;

-- Which night action a role performs. Villagers get 'suspect' — a real row,
-- written through the same code path, discarded unread at resolution.
create or replace function action_for_role(p_role player_role)
returns night_action_type
language sql
immutable
as $$
  select case p_role
    when 'mafia'    then 'kill'::night_action_type
    when 'doctor'   then 'protect'::night_action_type
    when 'officer'  then 'investigate'::night_action_type
    when 'villager' then 'suspect'::night_action_type
  end;
$$;

-- ===========================================================================
-- 0003_lobby.sql
-- ===========================================================================

-- ============================================================================
-- 0003_lobby.sql — create / join / profile / ready / config / start
--
-- Every one of these is SECURITY DEFINER. Clients hold no write grants on any
-- table; all mutation goes through these functions so the rules can't be
-- bypassed by crafting a direct insert.
-- ============================================================================

create or replace function create_room(
  p_nickname  text,
  p_avatar_id int,
  p_config    jsonb
)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_err       text;
  v_code      text;
  v_room      rooms;
  v_player_id uuid;
  v_attempts  int := 0;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;

  v_err := config_error(p_config);
  if v_err is not null then
    raise exception '%', v_err;
  end if;

  if p_avatar_id is null or p_avatar_id < 1 or p_avatar_id > 20 then
    raise exception 'Pick an avatar';
  end if;
  if p_nickname is null or length(btrim(p_nickname)) = 0 then
    raise exception 'Enter a name';
  end if;

  -- Retry on the astronomically unlikely code collision.
  loop
    v_attempts := v_attempts + 1;
    v_code := gen_room_code();
    begin
      insert into rooms (code, config)
      values (v_code, normalize_config(p_config))
      returning * into v_room;
      exit;
    exception when unique_violation then
      if v_attempts >= 10 then
        raise exception 'Could not allocate a room code, try again';
      end if;
    end;
  end loop;

  insert into players (room_id, user_id, nickname, avatar_id, seat_order, is_host)
  values (v_room.id, v_uid, btrim(p_nickname), p_avatar_id, 1, true)
  returning id into v_player_id;

  update rooms set host_player_id = v_player_id
  where id = v_room.id
  returning * into v_room;

  return v_room;
end;
$$;

-- ---------------------------------------------------------------------------

create or replace function join_room(p_code text, p_nickname text)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_room     rooms;
  v_existing uuid;
  v_count    int;
  v_seat     int;
  v_avatar   int;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;
  if p_nickname is null or length(btrim(p_nickname)) = 0 then
    raise exception 'Enter a name';
  end if;

  select * into v_room
  from rooms
  where code = upper(btrim(p_code))
  for update;

  if not found then
    raise exception 'No room with that code';
  end if;

  -- Reconnect: already seated, nothing to do. This is the path a refreshed or
  -- backgrounded phone takes, so it must stay cheap and side-effect free.
  select id into v_existing
  from players
  where room_id = v_room.id and user_id = v_uid;

  if v_existing is not null then
    return v_room;
  end if;

  if v_room.status <> 'lobby' then
    raise exception 'That game has already started';
  end if;

  select count(*) into v_count from players where room_id = v_room.id;
  if v_count >= (v_room.config->>'total_players')::int then
    raise exception 'That room is full';
  end if;

  select coalesce(max(seat_order), 0) + 1 into v_seat
  from players where room_id = v_room.id;

  -- Lowest unused avatar, so two players never start with the same portrait.
  select n into v_avatar
  from generate_series(1, 20) as n
  where n not in (select avatar_id from players where room_id = v_room.id)
  order by n
  limit 1;

  insert into players (room_id, user_id, nickname, avatar_id, seat_order)
  values (v_room.id, v_uid, btrim(p_nickname), v_avatar, v_seat);

  return v_room;
end;
$$;

-- ---------------------------------------------------------------------------

create or replace function set_profile(
  p_room_id   uuid,
  p_nickname  text,
  p_avatar_id int
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_status    room_status;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select status into v_status from rooms where id = p_room_id;
  if v_status <> 'lobby' then
    raise exception 'The game has already started';
  end if;

  if p_avatar_id is null or p_avatar_id < 1 or p_avatar_id > 20 then
    raise exception 'Pick an avatar';
  end if;
  if p_nickname is null or length(btrim(p_nickname)) = 0 then
    raise exception 'Enter a name';
  end if;

  begin
    update players
    set nickname = btrim(p_nickname),
        avatar_id = p_avatar_id
    where id = v_player_id;
  exception when unique_violation then
    raise exception 'Someone already took that avatar';
  end;
end;
$$;

create or replace function toggle_ready(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_status    room_status;
  v_ready     boolean;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select status into v_status from rooms where id = p_room_id;
  if v_status <> 'lobby' then
    raise exception 'The game has already started';
  end if;

  update players
  set is_ready = not is_ready
  where id = v_player_id
  returning is_ready into v_ready;

  return v_ready;
end;
$$;

create or replace function update_config(p_room_id uuid, p_config jsonb)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_err       text;
  v_joined    int;
begin
  select * into v_room from rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_player_id is null or v_player_id <> v_room.host_player_id then
    raise exception 'Only the host can change the settings';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'The game has already started';
  end if;

  v_err := config_error(p_config);
  if v_err is not null then
    raise exception '%', v_err;
  end if;

  select count(*) into v_joined from players where room_id = p_room_id;
  if (p_config->>'total_players')::int < v_joined then
    raise exception 'There are already % players in the room', v_joined;
  end if;

  update rooms set config = normalize_config(p_config)
  where id = p_room_id
  returning * into v_room;

  return v_room;
end;
$$;

-- ---------------------------------------------------------------------------

create or replace function leave_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_next_host uuid;
begin
  if v_player_id is null then
    return;
  end if;

  select * into v_room from rooms where id = p_room_id for update;

  if v_room.status <> 'lobby' then
    raise exception 'You cannot leave a game in progress';
  end if;

  delete from players where id = v_player_id;

  -- Hand the room to the next seat rather than orphaning it.
  if v_room.host_player_id = v_player_id then
    select id into v_next_host
    from players where room_id = p_room_id
    order by seat_order
    limit 1;

    if v_next_host is null then
      delete from rooms where id = p_room_id;
      return;
    end if;

    update players set is_host = true where id = v_next_host;
    update rooms set host_player_id = v_next_host where id = p_room_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------

create or replace function start_game(p_room_id uuid)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_joined    int;
  v_unready   int;
  v_total     int;
  v_mafia     int;
  v_officers  int;
  v_doctors   int;
  v_villagers int;
  v_roles     player_role[];
begin
  select * into v_room from rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_player_id is null or v_player_id <> v_room.host_player_id then
    raise exception 'Only the host can start the game';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'The game has already started';
  end if;

  v_total    := (v_room.config->>'total_players')::int;
  v_mafia    := (v_room.config->'roles'->>'mafia')::int;
  v_officers := (v_room.config->'roles'->>'officer')::int;
  v_doctors  := (v_room.config->'roles'->>'doctor')::int;
  v_villagers := v_total - v_mafia - v_officers - v_doctors;

  select count(*), count(*) filter (where not is_ready)
  into v_joined, v_unready
  from players where room_id = p_room_id;

  if v_joined <> v_total then
    raise exception '% players are seated but the room is set up for %', v_joined, v_total;
  end if;
  if v_unready > 0 then
    raise exception '% players are not ready yet', v_unready;
  end if;

  v_roles := array_fill('mafia'::player_role,    array[v_mafia])
          || array_fill('officer'::player_role,  array[v_officers])
          || array_fill('doctor'::player_role,   array[v_doctors])
          || array_fill('villager'::player_role, array[v_villagers]);

  -- Deal: shuffle the seats, not the roles, then zip.
  insert into player_secrets (player_id, room_id, role)
  select s.id, p_room_id, v_roles[s.rn]
  from (
    select id, row_number() over (order by random()) as rn
    from players
    where room_id = p_room_id
  ) s;

  update rooms
  set status        = 'in_progress',
      phase         = 'role_reveal',
      day_number    = 0,
      phase_ends_at = now() + make_interval(secs => phase_seconds(rooms.config, 'role_reveal'))
  where id = p_room_id
  returning * into v_room;

  insert into game_log (room_id, day_number, phase, kind, body)
  values (p_room_id, 0, 'role_reveal', 'game_started',
          jsonb_build_object('players', v_total));

  return v_room;
end;
$$;

-- ---------------------------------------------------------------------------

-- Same room, same people, fresh deal.
create or replace function rematch(p_room_id uuid)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
begin
  select * into v_room from rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_player_id is null or v_player_id <> v_room.host_player_id then
    raise exception 'Only the host can start a rematch';
  end if;
  if v_room.status <> 'finished' then
    raise exception 'That game is still running';
  end if;

  delete from player_secrets  where room_id = p_room_id;
  delete from night_actions   where room_id = p_room_id;
  delete from votes           where room_id = p_room_id;
  delete from private_results where room_id = p_room_id;
  delete from game_log        where room_id = p_room_id;

  update players
  set is_alive = true, is_ready = false
  where room_id = p_room_id;

  update rooms
  set status = 'lobby',
      phase = 'lobby',
      day_number = 0,
      phase_ends_at = null,
      winner = null
  where id = p_room_id
  returning * into v_room;

  return v_room;
end;
$$;

-- ===========================================================================
-- 0004_game.sql
-- ===========================================================================

-- ============================================================================
-- 0004_game.sql — night actions, voting, resolution, phase advancement
-- ============================================================================

-- Intentionally VOLATILE, not STABLE: it is called immediately after a
-- resolution function has mutated `players` inside the same transaction and
-- must observe those writes.
create or replace function check_winner(p_room_id uuid)
returns team
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alive int;
  v_mafia int;
begin
  select count(*), count(*) filter (where ps.role = 'mafia')
  into v_alive, v_mafia
  from players p
  join player_secrets ps on ps.player_id = p.id
  where p.room_id = p_room_id and p.is_alive;

  if v_mafia = 0 then
    return 'town';
  end if;
  if v_mafia * 2 >= v_alive then
    return 'mafia';
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Night actions
--
-- Every living player submits one, including villagers. Rejection messages are
-- deliberately vague about *why* a target is illegal — a specific message
-- ("you protected them last night") would be a role tell if glimpsed.
-- docs/GAME_DESIGN.md §2.7.
-- ---------------------------------------------------------------------------

create or replace function submit_night_action(
  p_room_id          uuid,
  p_target_player_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_role      player_role;
  v_action    night_action_type;
  v_alive     boolean;
  v_t_alive   boolean;
  v_t_role    player_role;
  v_prev      uuid;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select * into v_room from rooms where id = p_room_id;
  if v_room.phase <> 'night' then
    raise exception 'It is not night';
  end if;
  if now() >= v_room.phase_ends_at then
    raise exception 'The night is over';
  end if;

  select p.is_alive, ps.role into v_alive, v_role
  from players p join player_secrets ps on ps.player_id = p.id
  where p.id = v_player_id;

  if not v_alive then
    raise exception 'You are out of the game';
  end if;

  select p.is_alive, ps.role into v_t_alive, v_t_role
  from players p left join player_secrets ps on ps.player_id = p.id
  where p.id = p_target_player_id and p.room_id = p_room_id;

  if v_t_alive is null then
    raise exception 'That player is not in this room';
  end if;
  if not v_t_alive then
    raise exception 'You can''t choose that player tonight';
  end if;

  v_action := action_for_role(v_role);

  -- Mafia don't kill their own, and nobody investigates or kills themselves.
  if v_action = 'kill' and (p_target_player_id = v_player_id or v_t_role = 'mafia') then
    raise exception 'You can''t choose that player tonight';
  end if;
  if v_action = 'investigate' and p_target_player_id = v_player_id then
    raise exception 'You can''t choose that player tonight';
  end if;

  -- Doctors may self-protect, but not repeat a target on consecutive nights.
  if v_action = 'protect'
     and not coalesce((v_room.config->>'doctor_can_repeat_target')::boolean, false)
     and v_room.day_number > 1 then
    select target_player_id into v_prev
    from night_actions
    where room_id = p_room_id
      and day_number = v_room.day_number - 1
      and actor_player_id = v_player_id;

    if v_prev is not null and v_prev = p_target_player_id then
      raise exception 'You can''t choose that player tonight';
    end if;
  end if;

  insert into night_actions (room_id, day_number, actor_player_id, action_type, target_player_id)
  values (p_room_id, v_room.day_number, v_player_id, v_action, p_target_player_id)
  on conflict (room_id, day_number, actor_player_id)
  do update set target_player_id = excluded.target_player_id,
                updated_at = now();
end;
$$;

-- The §2.2 coordination channel: mafia see each other's live picks. Exposed as
-- a function rather than a table read so a non-mafia client gets nothing even
-- if it guesses the query.
create or replace function mafia_live_picks(p_room_id uuid)
returns table (
  actor_player_id  uuid,
  target_player_id uuid
)
language sql
security definer
stable
set search_path = public
as $$
  select na.actor_player_id, na.target_player_id
  from night_actions na
  join rooms r on r.id = na.room_id
  where na.room_id = p_room_id
    and na.day_number = r.day_number
    and na.action_type = 'kill'
    and exists (
      select 1
      from players me
      join player_secrets ms on ms.player_id = me.id
      where me.room_id = p_room_id
        and me.user_id = auth.uid()
        and ms.role = 'mafia'
    );
$$;

create or replace function my_mafia_team(p_room_id uuid)
returns table (
  player_id  uuid,
  nickname   text,
  avatar_id  int,
  seat_order int,
  is_alive   boolean
)
language sql
security definer
stable
set search_path = public
as $$
  select p.id, p.nickname, p.avatar_id, p.seat_order, p.is_alive
  from players p
  join player_secrets ps on ps.player_id = p.id
  where p.room_id = p_room_id
    and ps.role = 'mafia'
    and exists (
      select 1
      from players me
      join player_secrets ms on ms.player_id = me.id
      where me.room_id = p_room_id
        and me.user_id = auth.uid()
        and ms.role = 'mafia'
    )
  order by p.seat_order;
$$;

-- Roles are only readable by anyone other than their owner once the game is
-- over. This is what the endgame reveal screen calls.
create or replace function final_roles(p_room_id uuid)
returns table (player_id uuid, role player_role)
language sql
security definer
stable
set search_path = public
as $$
  select ps.player_id, ps.role
  from player_secrets ps
  join rooms r on r.id = ps.room_id
  where ps.room_id = p_room_id
    and r.status = 'finished'
    and is_room_member(p_room_id);
$$;

-- ---------------------------------------------------------------------------
-- Voting
-- ---------------------------------------------------------------------------

create or replace function cast_vote(
  p_room_id          uuid,
  p_target_player_id uuid  -- null = abstain
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_alive     boolean;
  v_t_alive   boolean;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select * into v_room from rooms where id = p_room_id;
  if v_room.phase <> 'day_vote' then
    raise exception 'Voting is not open';
  end if;
  if now() >= v_room.phase_ends_at then
    raise exception 'Voting has closed';
  end if;

  select is_alive into v_alive from players where id = v_player_id;
  if not v_alive then
    raise exception 'The dead do not vote';
  end if;

  if p_target_player_id is not null then
    select is_alive into v_t_alive
    from players where id = p_target_player_id and room_id = p_room_id;

    if v_t_alive is null then
      raise exception 'That player is not in this room';
    end if;
    if not v_t_alive then
      raise exception 'That player is already out';
    end if;
  end if;

  insert into votes (room_id, day_number, voter_player_id, target_player_id)
  values (p_room_id, v_room.day_number, v_player_id, p_target_player_id)
  on conflict (room_id, day_number, voter_player_id)
  do update set target_player_id = excluded.target_player_id,
                updated_at = now();
end;
$$;

-- Early finish for VOTING ONLY. Deliberately never applied to the night — see
-- docs/GAME_DESIGN.md §2.7 rule 2. The trigger only ever shortens the clock and
-- never advances the phase itself, which keeps it out of recursion.
create or replace function trg_vote_early_finish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room    rooms;
  v_alive   int;
  v_voted   int;
begin
  select * into v_room from rooms where id = new.room_id;
  if v_room.phase <> 'day_vote' then
    return new;
  end if;

  select count(*) into v_alive
  from players where room_id = new.room_id and is_alive;

  select count(*) into v_voted
  from votes
  where room_id = new.room_id and day_number = v_room.day_number;

  if v_voted >= v_alive then
    update rooms
    set phase_ends_at = least(phase_ends_at, now() + interval '3 seconds')
    where id = new.room_id and phase = 'day_vote';
  end if;

  return new;
end;
$$;

create trigger votes_early_finish
after insert or update on votes
for each row execute function trg_vote_early_finish();

-- ---------------------------------------------------------------------------
-- Resolution
-- ---------------------------------------------------------------------------

create or replace function resolve_night(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room        rooms;
  v_day         int;
  v_kill_target uuid;
  v_protected   boolean := false;
  v_died        uuid;
  v_died_name   text;
  v_died_role   player_role;
  v_reveal      boolean;
  v_flavour     text[] := array[
    'You slept badly. Somewhere a door closed twice.',
    'You heard footsteps on the stairs and then nothing at all.',
    'A dog barked until it didn''t. You lay awake a long time.',
    'Rain all night. You dreamt of someone calling your name.',
    'You woke once, certain the room was not empty. It was.',
    'A car idled outside your window for a while, then pulled away.'
  ];
begin
  select * into v_room from rooms where id = p_room_id;
  v_day := v_room.day_number;
  v_reveal := coalesce((v_room.config->>'reveal_role_on_death')::boolean, true);

  -- 'suspect' rows are villager decoys. They are never read. This query simply
  -- doesn't look at them.
  select na.target_player_id into v_kill_target
  from night_actions na
  join players actor on actor.id = na.actor_player_id
  where na.room_id = p_room_id
    and na.day_number = v_day
    and na.action_type = 'kill'
  group by na.target_player_id
  order by count(*) desc, min(actor.seat_order) asc
  limit 1;

  if v_kill_target is not null then
    select exists (
      select 1 from night_actions
      where room_id = p_room_id
        and day_number = v_day
        and action_type = 'protect'
        and target_player_id = v_kill_target
    ) into v_protected;
  end if;

  if v_kill_target is not null and not v_protected then
    v_died := v_kill_target;
  end if;

  -- One card per living player, computed BEFORE the death is applied so the
  -- victim still receives theirs.
  insert into private_results (room_id, day_number, player_id, kind, body)
  select
    p.room_id,
    v_day,
    p.id,
    case ps.role
      when 'officer' then 'investigation'
      when 'doctor'  then 'protection'
      when 'mafia'   then 'mafia_night'
      else 'quiet'
    end,
    case ps.role
      when 'officer' then jsonb_build_object(
        'acted',    na.id is not null,
        'target',   t.nickname,
        'is_mafia', coalesce(ts.role = 'mafia', false)
      )
      when 'doctor' then jsonb_build_object(
        'acted',  na.id is not null,
        'target', t.nickname,
        'saved',  coalesce(na.target_player_id = v_kill_target and v_protected, false)
      )
      when 'mafia' then jsonb_build_object(
        'target',  kt.nickname,
        'outcome', case
                     when v_kill_target is null then 'none'
                     when v_protected then 'saved'
                     else 'killed'
                   end
      )
      else jsonb_build_object(
        'text', v_flavour[1 + floor(random() * array_length(v_flavour, 1))::int]
      )
    end
  from players p
  join player_secrets ps on ps.player_id = p.id
  left join night_actions na
    on na.room_id = p.room_id and na.day_number = v_day and na.actor_player_id = p.id
  left join players t on t.id = na.target_player_id
  left join player_secrets ts on ts.player_id = t.id
  left join players kt on kt.id = v_kill_target
  where p.room_id = p_room_id and p.is_alive
  on conflict (room_id, day_number, player_id) do nothing;

  if v_died is not null then
    update players set is_alive = false where id = v_died;

    select p.nickname, ps.role into v_died_name, v_died_role
    from players p join player_secrets ps on ps.player_id = p.id
    where p.id = v_died;
  end if;

  insert into game_log (room_id, day_number, phase, kind, body)
  values (
    p_room_id, v_day, 'night', 'night_result',
    jsonb_build_object(
      'died',      v_died,
      'nickname',  v_died_name,
      'role',      case when v_reveal then v_died_role end,
      'protected', v_kill_target is not null and v_protected
    )
  );
end;
$$;

create or replace function resolve_day_vote(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room      rooms;
  v_day       int;
  v_abstain   int := 0;
  v_top       int;
  v_tied      int := 0;
  v_lynched   uuid;
  v_name      text;
  v_role      player_role;
  v_reveal    boolean;
begin
  select * into v_room from rooms where id = p_room_id;
  v_day := v_room.day_number;
  v_reveal := coalesce((v_room.config->>'reveal_role_on_death')::boolean, true);

  select count(*) into v_abstain
  from votes
  where room_id = p_room_id and day_number = v_day and target_player_id is null;

  select n into v_top
  from (
    select count(*) as n
    from votes
    where room_id = p_room_id and day_number = v_day and target_player_id is not null
    group by target_player_id
  ) t
  order by n desc
  limit 1;

  if v_top is not null then
    select count(*) into v_tied
    from (
      select target_player_id, count(*) as n
      from votes
      where room_id = p_room_id and day_number = v_day and target_player_id is not null
      group by target_player_id
    ) t
    where t.n = v_top;

    -- A tie lynches nobody, and so does a plurality of abstentions.
    if v_tied = 1 and v_abstain < v_top then
      select target_player_id into v_lynched
      from votes
      where room_id = p_room_id and day_number = v_day and target_player_id is not null
      group by target_player_id
      having count(*) = v_top;
    end if;
  end if;

  if v_lynched is not null then
    update players set is_alive = false where id = v_lynched;

    select p.nickname, ps.role into v_name, v_role
    from players p join player_secrets ps on ps.player_id = p.id
    where p.id = v_lynched;
  end if;

  insert into game_log (room_id, day_number, phase, kind, body)
  values (
    p_room_id, v_day, 'day_vote', 'lynch_result',
    jsonb_build_object(
      'died',     v_lynched,
      'nickname', v_name,
      'role',     case when v_reveal then v_role end,
      'votes',    coalesce(v_top, 0),
      'abstain',  v_abstain,
      'tied',     coalesce(v_tied, 0) > 1
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- advance_phase
--
-- Called by whichever client notices the deadline first. Idempotent: the row
-- lock serialises concurrent callers and the deadline re-check makes every
-- caller after the first a no-op. Ten phones firing at once produce exactly one
-- advance. docs/GAME_DESIGN.md §5.
-- ---------------------------------------------------------------------------

create or replace function advance_phase(p_room_id uuid)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room   rooms;
  v_winner team;
  v_next   game_phase;
  v_day    int;
begin
  select * into v_room from rooms where id = p_room_id for update;

  if not found then
    raise exception 'Room not found';
  end if;
  if v_room.phase in ('lobby', 'ended') then
    return v_room;
  end if;
  -- Not due yet. Another client already advanced us, or a clock is skewed.
  if v_room.phase_ends_at is null or now() < v_room.phase_ends_at then
    return v_room;
  end if;

  v_day := v_room.day_number;

  case v_room.phase
    when 'role_reveal' then
      v_next := 'night';
      v_day  := 1;

    when 'night' then
      perform resolve_night(p_room_id);
      v_winner := check_winner(p_room_id);
      v_next := case when v_winner is null
                     then 'day_discussion'::game_phase
                     else 'ended'::game_phase end;

    when 'day_discussion' then
      v_next := 'day_vote';

    when 'day_vote' then
      perform resolve_day_vote(p_room_id);
      v_winner := check_winner(p_room_id);
      v_next := case when v_winner is null
                     then 'day_result'::game_phase
                     else 'ended'::game_phase end;

    when 'day_result' then
      v_next := 'night';
      v_day  := v_day + 1;

    else
      return v_room;
  end case;

  if v_next = 'ended' then
    update rooms
    set phase = 'ended',
        status = 'finished',
        winner = v_winner,
        phase_ends_at = null
    where id = p_room_id
    returning * into v_room;

    insert into game_log (room_id, day_number, phase, kind, body)
    values (p_room_id, v_day, 'ended', 'game_over',
            jsonb_build_object('winner', v_winner));

    return v_room;
  end if;

  update rooms
  set phase = v_next,
      day_number = v_day,
      phase_ends_at = now() + make_interval(secs => phase_seconds(rooms.config, v_next))
  where id = p_room_id
  returning * into v_room;

  return v_room;
end;
$$;

-- Host may cut the discussion short. Deliberately NOT permitted during the
-- night: shortening the night leaks deliberation time to a table that can
-- watch each other.
create or replace function force_advance(p_room_id uuid)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room rooms;
begin
  select * into v_room from rooms where id = p_room_id;
  if not found then
    raise exception 'Room not found';
  end if;
  if my_player_id(p_room_id) is distinct from v_room.host_player_id then
    raise exception 'Only the host can skip ahead';
  end if;
  if v_room.phase <> 'day_discussion' then
    raise exception 'This phase cannot be skipped';
  end if;

  update rooms set phase_ends_at = now() where id = p_room_id;
  return advance_phase(p_room_id);
end;
$$;

-- Watchdog target for 0005. Covers the case where every phone backgrounded at
-- once and no client was awake to call advance_phase.
create or replace function advance_stale_rooms()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id from rooms
    where status = 'in_progress'
      and phase_ends_at is not null
      and phase_ends_at < now() - interval '20 seconds'
  loop
    perform advance_phase(r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ===========================================================================
-- 0005_rls.sql
-- ===========================================================================

-- ============================================================================
-- 0005_rls.sql — row level security and grants
--
-- Shape of the whole thing:
--   * Clients get SELECT only. Every write goes through a SECURITY DEFINER RPC.
--   * `player_secrets` is readable only by its owner, and is never published to
--     Realtime, so a role cannot leak over the wire either.
--   * Membership checks go through is_room_member(), a SECURITY DEFINER helper,
--     because a policy on `players` that queried `players` would recurse.
-- ============================================================================

alter table rooms            enable row level security;
alter table players          enable row level security;
alter table player_secrets   enable row level security;
alter table night_actions    enable row level security;
alter table votes            enable row level security;
alter table game_log         enable row level security;
alter table private_results  enable row level security;

-- Supabase grants privileges on new public tables to anon/authenticated by
-- default. Strip them back to read-only before adding policies.
revoke all on rooms, players, player_secrets, night_actions,
              votes, game_log, private_results
  from anon, authenticated;

grant select on rooms, players, player_secrets, night_actions,
                votes, game_log, private_results
  to authenticated;

-- ---------------------------------------------------------------------------
-- rooms
--
-- Note there is no policy allowing lookup by code. Joining goes through
-- join_room(), which is SECURITY DEFINER, so room codes cannot be enumerated
-- by an outsider probing the table.
-- ---------------------------------------------------------------------------

create policy rooms_select_member on rooms
  for select to authenticated
  using (is_room_member(id));

-- ---------------------------------------------------------------------------
-- players — public-safe columns only, so any member of the room may read it
-- ---------------------------------------------------------------------------

create policy players_select_member on players
  for select to authenticated
  using (is_room_member(room_id));

-- ---------------------------------------------------------------------------
-- player_secrets — your own role, and nobody else's, ever
-- ---------------------------------------------------------------------------

create policy player_secrets_select_own on player_secrets
  for select to authenticated
  using (player_id = my_player_id(room_id));

-- ---------------------------------------------------------------------------
-- night_actions
--
-- Your own row, plus kill rows belonging to your own mafia — that second clause
-- is what powers the live pick view in docs/GAME_DESIGN.md §2.2 over Realtime.
-- A villager's 'suspect' row is visible to nobody but the villager.
-- ---------------------------------------------------------------------------

create policy night_actions_select_own on night_actions
  for select to authenticated
  using (
    actor_player_id = my_player_id(room_id)
    or (
      action_type = 'kill'
      and exists (
        select 1
        from player_secrets ps
        where ps.player_id = my_player_id(night_actions.room_id)
          and ps.role = 'mafia'
      )
    )
  );

-- ---------------------------------------------------------------------------
-- votes — public by default, because voting patterns are the town's evidence
-- ---------------------------------------------------------------------------

create policy votes_select on votes
  for select to authenticated
  using (
    is_room_member(room_id)
    and (
      not coalesce(
        (select (r.config->>'secret_ballot')::boolean from rooms r where r.id = votes.room_id),
        false
      )
      or voter_player_id = my_player_id(room_id)
    )
  );

-- ---------------------------------------------------------------------------
-- game_log — the shared narrative, same for everyone in the room
-- ---------------------------------------------------------------------------

create policy game_log_select_member on game_log
  for select to authenticated
  using (is_room_member(room_id));

-- ---------------------------------------------------------------------------
-- private_results — one card per player per night, owner only
-- ---------------------------------------------------------------------------

create policy private_results_select_own on private_results
  for select to authenticated
  using (player_id = my_player_id(room_id));

-- ---------------------------------------------------------------------------
-- Function grants
--
-- Supabase grants EXECUTE on new functions to anon/authenticated by default.
-- The resolution internals must not be directly callable — otherwise a client
-- could resolve the night early, or repeatedly, on demand.
-- ---------------------------------------------------------------------------

revoke execute on function
  resolve_night(uuid),
  resolve_day_vote(uuid),
  check_winner(uuid),
  advance_stale_rooms(),
  gen_room_code(),
  normalize_config(jsonb)
  from anon, authenticated;

grant execute on function
  create_room(text, int, jsonb),
  join_room(text, text),
  set_profile(uuid, text, int),
  toggle_ready(uuid),
  update_config(uuid, jsonb),
  leave_room(uuid),
  start_game(uuid),
  rematch(uuid),
  submit_night_action(uuid, uuid),
  cast_vote(uuid, uuid),
  advance_phase(uuid),
  force_advance(uuid),
  mafia_live_picks(uuid),
  my_mafia_team(uuid),
  final_roles(uuid),
  is_room_member(uuid),
  my_player_id(uuid),
  config_error(jsonb),
  server_now()
  to authenticated;

-- ===========================================================================
-- 0006_realtime_cron.sql
-- ===========================================================================

-- ============================================================================
-- 0006_realtime_cron.sql — Realtime publication and the phase watchdog
-- ============================================================================

-- Realtime applies RLS per subscriber, but for UPDATE and DELETE events the
-- replica identity must carry the columns the policies read (room_id, player
-- identity). With the default (primary key only) a DELETE payload carries just
-- the id, the policy cannot be evaluated, and the event is dropped — which
-- would mean a player leaving the lobby never disappears from anyone's screen.
alter table rooms           replica identity full;
alter table players         replica identity full;
alter table night_actions   replica identity full;
alter table votes           replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'supabase_realtime publication not found; skipping';
    return;
  end if;

  -- player_secrets is deliberately absent. Roles must never cross the wire to
  -- anyone but their owner, and the cheapest way to guarantee that is for the
  -- replication stream never to carry them at all.
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table rooms;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'players'
  ) then
    alter publication supabase_realtime add table players;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_log'
  ) then
    alter publication supabase_realtime add table game_log;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'votes'
  ) then
    alter publication supabase_realtime add table votes;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'night_actions'
  ) then
    alter publication supabase_realtime add table night_actions;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'private_results'
  ) then
    alter publication supabase_realtime add table private_results;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Phase watchdog
--
-- Normal advancement is client-driven (docs/GAME_DESIGN.md §5). This only
-- catches rooms nobody is watching — every phone backgrounded at once, or the
-- whole table walked away mid-game. 20s of slack in advance_stale_rooms() keeps
-- it from racing live clients.
--
-- Requires the pg_cron extension. On Supabase: Database → Extensions → pg_cron.
-- If it is not enabled this block is skipped and the game still works; rooms
-- just need a live client to progress.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not installed; phase watchdog not scheduled';
    return;
  end if;

  perform cron.unschedule('mafia-phase-watchdog')
  where exists (select 1 from cron.job where jobname = 'mafia-phase-watchdog');

  perform cron.schedule(
    'mafia-phase-watchdog',
    '15 seconds',
    'select public.advance_stale_rooms();'
  );
end;
$$;

-- ===========================================================================
-- 0007_consensus.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Villager consensus reveal.
--
-- When every living villager names the same player on the same night, the
-- morning log says whether that player HAS A ROLE or is a PLAIN VILLAGER. It
-- never says which role. docs/GAME_DESIGN.md §3.2.
--
-- This is the first time a 'suspect' row has any mechanical effect. It does not
-- weaken §2.7: every living player still submits every night, the submission is
-- still invisible to everyone until resolution, and the villager's screen still
-- states plainly what their pick does. What changed is only that the text no
-- longer says the pick is discarded, because it no longer is.
-- ---------------------------------------------------------------------------

-- 1. config gains villager_consensus_reveal (default on).
create or replace function normalize_config(p_config jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_timers jsonb := coalesce(p_config->'timers', '{}'::jsonb);
begin
  return jsonb_build_object(
    'total_players', (p_config->>'total_players')::int,
    'roles', jsonb_build_object(
      'mafia',   coalesce((p_config->'roles'->>'mafia')::int, 1),
      'officer', coalesce((p_config->'roles'->>'officer')::int, 1),
      'doctor',  coalesce((p_config->'roles'->>'doctor')::int, 1)
    ),
    'timers', jsonb_build_object(
      'role_reveal',    greatest(5,  least(60,  coalesce((v_timers->>'role_reveal')::int, 15))),
      'night',          greatest(15, least(180, coalesce((v_timers->>'night')::int, 45))),
      'day_discussion', greatest(30, least(600, coalesce((v_timers->>'day_discussion')::int, 180))),
      'day_vote',       greatest(15, least(180, coalesce((v_timers->>'day_vote')::int, 60))),
      'day_result',     greatest(5,  least(60,  coalesce((v_timers->>'day_result')::int, 15)))
    ),
    'reveal_role_on_death',      coalesce((p_config->>'reveal_role_on_death')::boolean, true),
    'secret_ballot',             coalesce((p_config->>'secret_ballot')::boolean, false),
    'doctor_can_repeat_target',  coalesce((p_config->>'doctor_can_repeat_target')::boolean, false),
    'villager_consensus_reveal', coalesce((p_config->>'villager_consensus_reveal')::boolean, true)
  );
end;
$$;

-- Existing rooms predate the key. normalize_config defaults it on read, but
-- backfilling keeps the stored row honest about what the table is playing.
-- jsonb_exists() rather than the `?` operator: some Postgres drivers treat a
-- bare `?` as a bind placeholder and mangle the statement. The function form is
-- identical and safe to paste anywhere.
update rooms
set config = config || jsonb_build_object('villager_consensus_reveal', true)
where not jsonb_exists(config, 'villager_consensus_reveal');

-- 2. resolve_night, with the consensus step added.
create or replace function resolve_night(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room          rooms;
  v_day           int;
  v_kill_target   uuid;
  v_protected     boolean := false;
  v_died          uuid;
  v_died_name     text;
  v_died_role     player_role;
  v_reveal        boolean;
  v_consensus_on  boolean;
  v_villagers     int := 0;
  v_con_target    uuid;
  v_con_name      text;
  v_con_has_role  boolean;
  v_flavour       text[] := array[
    'You slept badly. Somewhere a door closed twice.',
    'You heard footsteps on the stairs and then nothing at all.',
    'A dog barked until it didn''t. You lay awake a long time.',
    'Rain all night. You dreamt of someone calling your name.',
    'You woke once, certain the room was not empty. It was.',
    'A car idled outside your window for a while, then pulled away.'
  ];
begin
  select * into v_room from rooms where id = p_room_id;
  v_day := v_room.day_number;
  v_reveal := coalesce((v_room.config->>'reveal_role_on_death')::boolean, true);
  v_consensus_on :=
    coalesce((v_room.config->>'villager_consensus_reveal')::boolean, true);

  -- The mafia kill. 'suspect' rows never enter this tally; the query simply
  -- doesn't look at them.
  select na.target_player_id into v_kill_target
  from night_actions na
  join players actor on actor.id = na.actor_player_id
  where na.room_id = p_room_id
    and na.day_number = v_day
    and na.action_type = 'kill'
  group by na.target_player_id
  order by count(*) desc, min(actor.seat_order) asc
  limit 1;

  if v_kill_target is not null then
    select exists (
      select 1 from night_actions
      where room_id = p_room_id
        and day_number = v_day
        and action_type = 'protect'
        and target_player_id = v_kill_target
    ) into v_protected;
  end if;

  if v_kill_target is not null and not v_protected then
    v_died := v_kill_target;
  end if;

  -- -----------------------------------------------------------------------
  -- Villager consensus. Evaluated against who was alive DURING the night, so
  -- it runs before the death below is applied.
  -- -----------------------------------------------------------------------
  if v_consensus_on then
    select count(*) into v_villagers
    from players p
    join player_secrets ps on ps.player_id = p.id
    where p.room_id = p_room_id and p.is_alive and ps.role = 'villager';

    -- Two is the floor on purpose. With a single villager left, "all villagers
    -- agree" is just that one player's pick, which would hand them a free
    -- check every night for nothing.
    if v_villagers >= 2 then
      -- At most one group can reach the full count, so this returns either the
      -- unanimous target or nothing. A villager who submitted nothing breaks
      -- unanimity, which is intended: it has to be ALL of them.
      select na.target_player_id into v_con_target
      from night_actions na
      join players actor         on actor.id = na.actor_player_id
      join player_secrets aps    on aps.player_id = actor.id
      where na.room_id = p_room_id
        and na.day_number = v_day
        and na.action_type = 'suspect'
        and actor.is_alive
        and aps.role = 'villager'
      group by na.target_player_id
      having count(*) = v_villagers;
    end if;

    if v_con_target is not null then
      select p.nickname, ps.role <> 'villager'
        into v_con_name, v_con_has_role
      from players p
      join player_secrets ps on ps.player_id = p.id
      where p.id = v_con_target;

      insert into game_log (room_id, day_number, phase, kind, body)
      values (
        p_room_id, v_day, 'night', 'consensus_result',
        jsonb_build_object(
          'nickname',  v_con_name,
          -- The whole payload. Deliberately NOT the role: the town learns
          -- only that this player is, or is not, a plain villager.
          'has_role',  v_con_has_role,
          'villagers', v_villagers
        )
      );
    end if;
  end if;

  -- One card per living player, computed BEFORE the death is applied so the
  -- victim still receives theirs.
  insert into private_results (room_id, day_number, player_id, kind, body)
  select
    p.room_id,
    v_day,
    p.id,
    case ps.role
      when 'officer' then 'investigation'
      when 'doctor'  then 'protection'
      when 'mafia'   then 'mafia_night'
      else 'quiet'
    end,
    case ps.role
      when 'officer' then jsonb_build_object(
        'acted',    na.id is not null,
        'target',   t.nickname,
        'is_mafia', coalesce(ts.role = 'mafia', false)
      )
      when 'doctor' then jsonb_build_object(
        'acted',  na.id is not null,
        'target', t.nickname,
        'saved',  coalesce(na.target_player_id = v_kill_target and v_protected, false)
      )
      when 'mafia' then jsonb_build_object(
        'target',  kt.nickname,
        'outcome', case
                     when v_kill_target is null then 'none'
                     when v_protected then 'saved'
                     else 'killed'
                   end
      )
      else jsonb_build_object(
        'text', v_flavour[1 + floor(random() * array_length(v_flavour, 1))::int]
      )
    end
  from players p
  join player_secrets ps on ps.player_id = p.id
  left join night_actions na
    on na.room_id = p.room_id and na.day_number = v_day and na.actor_player_id = p.id
  left join players t on t.id = na.target_player_id
  left join player_secrets ts on ts.player_id = t.id
  left join players kt on kt.id = v_kill_target
  where p.room_id = p_room_id and p.is_alive
  on conflict (room_id, day_number, player_id) do nothing;

  if v_died is not null then
    update players set is_alive = false where id = v_died;

    select p.nickname, ps.role into v_died_name, v_died_role
    from players p join player_secrets ps on ps.player_id = p.id
    where p.id = v_died;
  end if;

  insert into game_log (room_id, day_number, phase, kind, body)
  values (
    p_room_id, v_day, 'night', 'night_result',
    jsonb_build_object(
      'died',      v_died,
      'nickname',  v_died_name,
      'role',      case when v_reveal then v_died_role end,
      'protected', v_kill_target is not null and v_protected
    )
  );
end;
$$;

-- CREATE OR REPLACE keeps existing privileges, so 0005's revokes still hold.
-- Restated anyway: if 0007 is ever run against a database where 0005 has not
-- landed, Supabase's default grant to anon/authenticated would leave the
-- resolution internals directly callable, and a client could resolve the night
-- early or repeatedly on demand.
revoke execute on function
  resolve_night(uuid),
  normalize_config(jsonb)
  from anon, authenticated;

-- ===========================================================================
-- 0008_shared_mafia_target.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The mafia share one target.
--
-- Previously each mafia submitted their own 'kill' row and resolution took a
-- plurality, with ties broken by the lowest-seated mafia. Now any mafia's tap
-- sets the target for the whole team: the write fans out to every living
-- mafia's row, so all of them hold the same value. Last tap wins.
--
-- Two reasons this is better here:
--
--  * It removes the "marked by a teammate" UI state entirely. Every role's
--    night screen shows exactly one selected card, so a mafia's screen is
--    structurally identical to a villager's — which is what §2.2 always
--    claimed and the old hold-to-reveal teammate panel never actually
--    delivered. docs/GAME_DESIGN.md §2.7 rule 5.
--  * Coordination becomes unambiguous. With separate picks, three mafia on
--    three different targets had to guess which would win the plurality.
--
-- resolve_night needs no change: its plurality query over a set of identical
-- rows returns that target, and the seat-order tie-break simply never fires.
-- ---------------------------------------------------------------------------

create or replace function submit_night_action(
  p_room_id          uuid,
  p_target_player_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_role      player_role;
  v_action    night_action_type;
  v_alive     boolean;
  v_t_alive   boolean;
  v_t_role    player_role;
  v_prev      uuid;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select * into v_room from rooms where id = p_room_id;
  if v_room.phase <> 'night' then
    raise exception 'It is not night';
  end if;
  if now() >= v_room.phase_ends_at then
    raise exception 'The night is over';
  end if;

  select p.is_alive, ps.role into v_alive, v_role
  from players p join player_secrets ps on ps.player_id = p.id
  where p.id = v_player_id;

  if not v_alive then
    raise exception 'You are out of the game';
  end if;

  select p.is_alive, ps.role into v_t_alive, v_t_role
  from players p left join player_secrets ps on ps.player_id = p.id
  where p.id = p_target_player_id and p.room_id = p_room_id;

  if v_t_alive is null then
    raise exception 'That player is not in this room';
  end if;
  if not v_t_alive then
    raise exception 'You can''t choose that player tonight';
  end if;

  v_action := action_for_role(v_role);

  -- Mafia don't kill their own, and nobody investigates or kills themselves.
  -- The mafia check subsumes self-targeting: the actor is mafia too.
  if v_action = 'kill' and (p_target_player_id = v_player_id or v_t_role = 'mafia') then
    raise exception 'You can''t choose that player tonight';
  end if;
  if v_action = 'investigate' and p_target_player_id = v_player_id then
    raise exception 'You can''t choose that player tonight';
  end if;

  -- Doctors may self-protect, but not repeat a target on consecutive nights.
  if v_action = 'protect'
     and not coalesce((v_room.config->>'doctor_can_repeat_target')::boolean, false)
     and v_room.day_number > 1 then
    select target_player_id into v_prev
    from night_actions
    where room_id = p_room_id
      and day_number = v_room.day_number - 1
      and actor_player_id = v_player_id;

    if v_prev is not null and v_prev = p_target_player_id then
      raise exception 'You can''t choose that player tonight';
    end if;
  end if;

  if v_action = 'kill' then
    -- Fan the choice out to every living mafia, so the team holds one target
    -- and each of their screens shows the same single selected card.
    --
    -- A dead mafia is excluded, which means their stale row from an earlier
    -- night is left alone. Harmless: resolve_night only ever reads rows for
    -- the current day_number.
    insert into night_actions
      (room_id, day_number, actor_player_id, action_type, target_player_id)
    select p_room_id, v_room.day_number, p.id, 'kill', p_target_player_id
    from players p
    join player_secrets ps on ps.player_id = p.id
    where p.room_id = p_room_id
      and p.is_alive
      and ps.role = 'mafia'
    on conflict (room_id, day_number, actor_player_id)
    do update set target_player_id = excluded.target_player_id,
                  updated_at = now();
  else
    insert into night_actions
      (room_id, day_number, actor_player_id, action_type, target_player_id)
    values (p_room_id, v_room.day_number, v_player_id, v_action, p_target_player_id)
    on conflict (room_id, day_number, actor_player_id)
    do update set target_player_id = excluded.target_player_id,
                  updated_at = now();
  end if;
end;
$$;

-- CREATE OR REPLACE preserves grants, so 0005 still governs this function.
-- Restated in case 0008 ever runs on a database where 0005 has not landed.
grant execute on function submit_night_action(uuid, uuid) to authenticated;

-- mafia_live_picks() existed only to feed the teammate panel. With one shared
-- target it would return N identical rows telling a mafia what their own row
-- already says, so it is dead. Dropped rather than left behind: an unused
-- SECURITY DEFINER function that reads other players' night actions is exactly
-- the kind of thing that rots into a leak.
--
-- The night_actions RLS policy that lets mafia read each other's kill rows is
-- deliberately left in place. It now exposes nothing new — every one of those
-- rows holds the same target as the reader's own.
drop function if exists mafia_live_picks(uuid);

-- ===========================================================================
-- 0009_night_reveal.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Name the attacked player in the night log, so the morning reveal has
-- somebody to land on.
--
-- The animation walks a highlight randomly across the table, slows to a stop
-- on the attacked player, slashes them in red, and then either greys them out
-- (killed) or pulses a green halo (the doctor got there first).
--
-- INFORMATION CHANGE, deliberate. When the victim dies, `died` and `nickname`
-- already identified them, so nothing is new. When the doctor saved them, the
-- log previously said only "someone was attacked and lived" and never who.
-- `attacked` now names them. That is real town information:
--
--   * Mafia do not target their own, so a saved player is near-cleared.
--   * It confirms a doctor is alive and was watching that player.
--
-- Accepted because the reveal is public and byte-identical on every screen —
-- it is not a §2.7 behavioural leak, it is a rules decision about how much the
-- town learns. docs/GAME_DESIGN.md §2.6.
-- ---------------------------------------------------------------------------

create or replace function resolve_night(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room          rooms;
  v_day           int;
  v_kill_target   uuid;
  v_protected     boolean := false;
  v_died          uuid;
  v_died_name     text;
  v_died_role     player_role;
  v_att_name      text;
  v_reveal        boolean;
  v_consensus_on  boolean;
  v_villagers     int := 0;
  v_con_target    uuid;
  v_con_name      text;
  v_con_has_role  boolean;
  v_flavour       text[] := array[
    'You slept badly. Somewhere a door closed twice.',
    'You heard footsteps on the stairs and then nothing at all.',
    'A dog barked until it didn''t. You lay awake a long time.',
    'Rain all night. You dreamt of someone calling your name.',
    'You woke once, certain the room was not empty. It was.',
    'A car idled outside your window for a while, then pulled away.'
  ];
begin
  select * into v_room from rooms where id = p_room_id;
  v_day := v_room.day_number;
  v_reveal := coalesce((v_room.config->>'reveal_role_on_death')::boolean, true);
  v_consensus_on :=
    coalesce((v_room.config->>'villager_consensus_reveal')::boolean, true);

  -- The mafia kill. Every living mafia holds the same target (§2.2), so this
  -- is effectively a single read; the plurality and seat-order tie-break remain
  -- only as a safety net for mixed rows. 'suspect' rows never enter this tally.
  select na.target_player_id into v_kill_target
  from night_actions na
  join players actor on actor.id = na.actor_player_id
  where na.room_id = p_room_id
    and na.day_number = v_day
    and na.action_type = 'kill'
  group by na.target_player_id
  order by count(*) desc, min(actor.seat_order) asc
  limit 1;

  if v_kill_target is not null then
    select exists (
      select 1 from night_actions
      where room_id = p_room_id
        and day_number = v_day
        and action_type = 'protect'
        and target_player_id = v_kill_target
    ) into v_protected;

    -- Read before the death is applied; the name is the same either way, but
    -- keeping it here means one code path for killed and saved alike.
    select nickname into v_att_name from players where id = v_kill_target;
  end if;

  if v_kill_target is not null and not v_protected then
    v_died := v_kill_target;
  end if;

  -- -----------------------------------------------------------------------
  -- Villager consensus (§3.2). Evaluated against who was alive DURING the
  -- night, so it runs before the death below is applied.
  -- -----------------------------------------------------------------------
  if v_consensus_on then
    select count(*) into v_villagers
    from players p
    join player_secrets ps on ps.player_id = p.id
    where p.room_id = p_room_id and p.is_alive and ps.role = 'villager';

    -- Two is the floor on purpose. With a single villager left, "all villagers
    -- agree" is just that one player's pick, which would hand them a free
    -- check every night for nothing.
    if v_villagers >= 2 then
      -- At most one group can reach the full count, so this returns either the
      -- unanimous target or nothing. A villager who submitted nothing breaks
      -- unanimity, which is intended: it has to be ALL of them.
      select na.target_player_id into v_con_target
      from night_actions na
      join players actor         on actor.id = na.actor_player_id
      join player_secrets aps    on aps.player_id = actor.id
      where na.room_id = p_room_id
        and na.day_number = v_day
        and na.action_type = 'suspect'
        and actor.is_alive
        and aps.role = 'villager'
      group by na.target_player_id
      having count(*) = v_villagers;
    end if;

    if v_con_target is not null then
      select p.nickname, ps.role <> 'villager'
        into v_con_name, v_con_has_role
      from players p
      join player_secrets ps on ps.player_id = p.id
      where p.id = v_con_target;

      insert into game_log (room_id, day_number, phase, kind, body)
      values (
        p_room_id, v_day, 'night', 'consensus_result',
        jsonb_build_object(
          'nickname',  v_con_name,
          -- The whole payload. Deliberately NOT the role: the town learns
          -- only that this player is, or is not, a plain villager.
          'has_role',  v_con_has_role,
          'villagers', v_villagers
        )
      );
    end if;
  end if;

  -- One card per living player, computed BEFORE the death is applied so the
  -- victim still receives theirs.
  insert into private_results (room_id, day_number, player_id, kind, body)
  select
    p.room_id,
    v_day,
    p.id,
    case ps.role
      when 'officer' then 'investigation'
      when 'doctor'  then 'protection'
      when 'mafia'   then 'mafia_night'
      else 'quiet'
    end,
    case ps.role
      when 'officer' then jsonb_build_object(
        'acted',    na.id is not null,
        'target',   t.nickname,
        'is_mafia', coalesce(ts.role = 'mafia', false)
      )
      when 'doctor' then jsonb_build_object(
        'acted',  na.id is not null,
        'target', t.nickname,
        'saved',  coalesce(na.target_player_id = v_kill_target and v_protected, false)
      )
      when 'mafia' then jsonb_build_object(
        'target',  kt.nickname,
        'outcome', case
                     when v_kill_target is null then 'none'
                     when v_protected then 'saved'
                     else 'killed'
                   end
      )
      else jsonb_build_object(
        'text', v_flavour[1 + floor(random() * array_length(v_flavour, 1))::int]
      )
    end
  from players p
  join player_secrets ps on ps.player_id = p.id
  left join night_actions na
    on na.room_id = p.room_id and na.day_number = v_day and na.actor_player_id = p.id
  left join players t on t.id = na.target_player_id
  left join player_secrets ts on ts.player_id = t.id
  left join players kt on kt.id = v_kill_target
  where p.room_id = p_room_id and p.is_alive
  on conflict (room_id, day_number, player_id) do nothing;

  if v_died is not null then
    update players set is_alive = false where id = v_died;

    select p.nickname, ps.role into v_died_name, v_died_role
    from players p join player_secrets ps on ps.player_id = p.id
    where p.id = v_died;
  end if;

  insert into game_log (room_id, day_number, phase, kind, body)
  values (
    p_room_id, v_day, 'night', 'night_result',
    jsonb_build_object(
      'died',          v_died,
      'nickname',      v_died_name,
      'role',          case when v_reveal then v_died_role end,
      'protected',     v_kill_target is not null and v_protected,
      -- Whom the mafia went for, killed or not. Null when they reached no
      -- agreement at all, in which case there is nothing to animate.
      'attacked',      v_kill_target,
      'attacked_name', v_att_name
    )
  );
end;
$$;

-- CREATE OR REPLACE preserves grants, so 0005's revoke still holds. Restated
-- in case this ever runs on a database where 0005 has not landed.
revoke execute on function resolve_night(uuid) from anon, authenticated;

-- ===========================================================================
-- 0010_vote_calls.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- "Call the vote" becomes a petition instead of a host button.
--
-- Any living player may ask to end the discussion early. The count is public
-- and live, so the table can see the room turning without anyone saying so.
-- Once a strict majority of the living have called it, the discussion clock is
-- set to now() and the normal advance path takes over.
--
-- Replaces the host-only skip in the UI. force_advance() is left in place as a
-- host override, but it is no longer the primary way a discussion ends.
--
-- Safe for the day only. There is deliberately no night equivalent: ending the
-- night early leaks deliberation time to a table that can watch each other.
-- docs/GAME_DESIGN.md §2.7 rule 2.
-- ---------------------------------------------------------------------------

create table if not exists vote_calls (
  room_id    uuid not null references rooms(id) on delete cascade,
  day_number int  not null,
  player_id  uuid not null references players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, day_number, player_id)
);

create index if not exists vote_calls_room_day_idx
  on vote_calls (room_id, day_number);

alter table vote_calls enable row level security;

-- Clients read only; the toggle below is the only way to write.
revoke all on table vote_calls from anon, authenticated;
grant select on table vote_calls to authenticated;

drop policy if exists vote_calls_select_room on vote_calls;
create policy vote_calls_select_room on vote_calls
  for select to authenticated
  using (is_room_member(room_id));

-- ---------------------------------------------------------------------------
-- toggle_vote_call
--
-- Idempotent per player: calling it again withdraws. Returns the new count so
-- a client can render immediately without waiting for Realtime.
-- ---------------------------------------------------------------------------
create or replace function toggle_vote_call(p_room_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_alive     boolean;
  v_count     int;
  v_living    int;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select * into v_room from rooms where id = p_room_id;
  if v_room.phase <> 'day_discussion' then
    raise exception 'There is nothing to call right now';
  end if;

  select is_alive into v_alive from players where id = v_player_id;
  if not v_alive then
    raise exception 'You are out of the game';
  end if;

  if exists (
    select 1 from vote_calls
    where room_id = p_room_id
      and day_number = v_room.day_number
      and player_id = v_player_id
  ) then
    delete from vote_calls
    where room_id = p_room_id
      and day_number = v_room.day_number
      and player_id = v_player_id;
  else
    insert into vote_calls (room_id, day_number, player_id)
    values (p_room_id, v_room.day_number, v_player_id);
  end if;

  select count(*) into v_count
  from vote_calls
  where room_id = p_room_id and day_number = v_room.day_number;

  select count(*) into v_living
  from players where room_id = p_room_id and is_alive;

  -- Strict majority, so a tie does not cut the discussion short. Only the
  -- deadline is moved; advance_phase still does the advancing, which keeps one
  -- code path for every transition and avoids recursing from inside a write.
  if v_count * 2 > v_living then
    update rooms set phase_ends_at = now() where id = p_room_id;
  end if;

  return v_count;
end;
$$;

grant execute on function toggle_vote_call(uuid) to authenticated;

-- Live count for everyone without polling. replica identity full so RLS can be
-- evaluated against DELETE payloads too — withdrawing has to propagate.
alter table vote_calls replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'vote_calls'
     )
  then
    alter publication supabase_realtime add table vote_calls;
  end if;
end;
$$;

-- Stale rows from finished days are harmless but pointless; a rematch resets
-- the room, so clear them with it.
create or replace function rematch_clear_vote_calls()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'lobby' and old.status is distinct from 'lobby' then
    delete from vote_calls where room_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rematch_clear_vote_calls on rooms;
create trigger trg_rematch_clear_vote_calls
  after update of status on rooms
  for each row execute function rematch_clear_vote_calls();


-- ===========================================================================
-- 0011_pause.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 0011_pause.sql — the host may freeze the game mid-phase
--
-- A table game gets interrupted: someone has to answer the door, the pizza
-- arrives, a player's phone dies. Without a pause the only options are to let
-- the night resolve without half the table or to abandon the room, so the host
-- gets one control that stops the world.
--
-- Shape of it:
--
--   * `rooms.paused_at` holds the moment the host froze the game, and is null
--     whenever the game is running. `phase_ends_at` is deliberately NOT
--     rewritten at pause time — the remaining time is `phase_ends_at -
--     paused_at`, so the clock resumes exactly where it stopped and the
--     deadline stays the one thing every client derives its countdown from
--     (docs/GAME_DESIGN.md §5). Resuming pushes the deadline forward by however
--     long the pause lasted.
--
--   * Advancement stops. `advance_phase` returns the room untouched while
--     paused, which is enough to freeze the whole machine, since every
--     transition in the game goes through it.
--
--   * Writes stop too, enforced by triggers rather than by a check inside each
--     RPC. A frozen game that still accepts a vote is not frozen, and a trigger
--     covers every write path including ones added later.
--
--   * A pause cannot outlive the host. If the host's phone dies mid-pause the
--     room would otherwise be stuck forever, so a pause older than
--     `pause_cap()` resumes itself the next time anybody calls `advance_phase`
--     — a live client, or the pg_cron watchdog. The cap is mirrored in the
--     client as PAUSE_CAP_SECONDS (src/lib/game/phases.ts); keep the two in
--     sync.
--
-- Pausing is symmetric for every player: it is public, it changes nothing about
-- the game state, and it adds the same time to everyone's clock. That is why it
-- is safe at night where skipping ahead is not (§2.7 rule 2) — shortening the
-- night leaks deliberation time, extending it leaks nothing.
-- ---------------------------------------------------------------------------

alter table rooms add column if not exists paused_at timestamptz;

comment on column rooms.paused_at is
  'When the host froze the game, or null while it runs. Time left in the phase '
  'is phase_ends_at - paused_at; resuming adds the pause duration to '
  'phase_ends_at. Invariant: non-null only while status = ''in_progress'', '
  'held by the rooms_clear_pause trigger.';

-- How long a pause may last before the room resumes without the host. Long
-- enough for a real interruption, short enough that a dead host's phone does
-- not end the game.
create or replace function pause_cap()
returns interval
language sql
immutable
as $$
  select interval '10 minutes';
$$;

-- ---------------------------------------------------------------------------
-- The invariant: `paused_at` is meaningless outside a running game.
--
-- Cheaper and harder to get wrong than clearing it in start_game, rematch and
-- the 'ended' branch of advance_phase separately. A stale paused_at surviving
-- into the next game would freeze that game from its first second, and the only
-- way out would be the cap.
-- ---------------------------------------------------------------------------

create or replace function trg_clear_pause_off_game()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from 'in_progress' then
    new.paused_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists rooms_clear_pause on rooms;
create trigger rooms_clear_pause
  before insert or update on rooms
  for each row execute function trg_clear_pause_off_game();

-- ---------------------------------------------------------------------------
-- set_pause
--
-- Explicitly `p_paused` rather than a toggle: two taps on a laggy phone, or the
-- host's two devices, must not leave the room in the state nobody asked for.
-- Idempotent in both directions — re-pausing an already paused room must not
-- restart the pause clock and give the table another ten minutes.
-- ---------------------------------------------------------------------------

create or replace function set_pause(p_room_id uuid, p_paused boolean)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room rooms;
begin
  -- Serialises a double tap, the same way advance_phase serialises ten phones.
  select * into v_room from rooms where id = p_room_id for update;

  if not found then
    raise exception 'Room not found';
  end if;
  if my_player_id(p_room_id) is distinct from v_room.host_player_id then
    raise exception 'Only the host can pause the game';
  end if;
  if v_room.status <> 'in_progress' then
    raise exception 'There is no game to pause';
  end if;

  if p_paused then
    if v_room.paused_at is not null then
      return v_room;
    end if;

    update rooms set paused_at = now()
    where id = p_room_id
    returning * into v_room;
  else
    if v_room.paused_at is null then
      return v_room;
    end if;

    -- Hand back exactly what was on the clock. phase_ends_at is null only for
    -- phases without a clock, none of which are reachable while in_progress;
    -- null + interval is null anyway, so this is safe either way.
    update rooms
    set phase_ends_at = phase_ends_at + (now() - paused_at),
        paused_at = null
    where id = p_room_id
    returning * into v_room;
  end if;

  return v_room;
end;
$$;

-- ---------------------------------------------------------------------------
-- Writes are frozen with the clock.
--
-- A trigger rather than a guard inside submit_night_action / cast_vote /
-- toggle_vote_call: there are three of them today, the two interesting ones
-- have been rewritten twice already (0008, 0010), and the rule belongs to the
-- tables rather than to any one entry point.
--
-- The message is the same in every case on purpose. It is the one rejection a
-- player is allowed to understand — it says nothing about the game, and a
-- neighbour glimpsing it learns only what they can already see on their own
-- screen.
-- ---------------------------------------------------------------------------

create or replace function trg_reject_while_paused()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room_id uuid;
begin
  if tg_op = 'DELETE' then
    v_room_id := old.room_id;
  else
    v_room_id := new.room_id;
  end if;

  -- paused_at is non-null only during a running game (rooms_clear_pause), so
  -- this never stands in the way of a rematch clearing its old rows.
  if exists (
    select 1 from rooms where id = v_room_id and paused_at is not null
  ) then
    raise exception 'The game is paused';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists night_actions_not_paused on night_actions;
create trigger night_actions_not_paused
  before insert or update or delete on night_actions
  for each row execute function trg_reject_while_paused();

drop trigger if exists votes_not_paused on votes;
create trigger votes_not_paused
  before insert or update or delete on votes
  for each row execute function trg_reject_while_paused();

drop trigger if exists vote_calls_not_paused on vote_calls;
create trigger vote_calls_not_paused
  before insert or update or delete on vote_calls
  for each row execute function trg_reject_while_paused();

-- ---------------------------------------------------------------------------
-- advance_phase, with the pause guard.
--
-- Unchanged from 0004 below the guard. Every phase transition in the game is
-- this function, so stopping it here is what makes a pause a pause.
-- ---------------------------------------------------------------------------

create or replace function advance_phase(p_room_id uuid)
returns rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room   rooms;
  v_winner team;
  v_next   game_phase;
  v_day    int;
begin
  select * into v_room from rooms where id = p_room_id for update;

  if not found then
    raise exception 'Room not found';
  end if;
  if v_room.phase in ('lobby', 'ended') then
    return v_room;
  end if;

  -- Paused. The frozen deadline is in the past by now, so without this the
  -- first client to tick would resolve the phase the host just stopped.
  if v_room.paused_at is not null then
    if now() - v_room.paused_at < pause_cap() then
      return v_room;
    end if;

    -- The cap ran out — the host is not coming back. Resume on their behalf,
    -- give the table its remaining time, and fall through: the restored
    -- deadline is in the future, so the checks below return without advancing.
    -- Reached by any live client, and by advance_stale_rooms() when there are
    -- none (the frozen deadline is stale, so the watchdog keeps calling us).
    update rooms
    set phase_ends_at = phase_ends_at + (now() - paused_at),
        paused_at = null
    where id = p_room_id
    returning * into v_room;
  end if;

  -- Not due yet. Another client already advanced us, or a clock is skewed.
  if v_room.phase_ends_at is null or now() < v_room.phase_ends_at then
    return v_room;
  end if;

  v_day := v_room.day_number;

  case v_room.phase
    when 'role_reveal' then
      v_next := 'night';
      v_day  := 1;

    when 'night' then
      perform resolve_night(p_room_id);
      v_winner := check_winner(p_room_id);
      v_next := case when v_winner is null
                     then 'day_discussion'::game_phase
                     else 'ended'::game_phase end;

    when 'day_discussion' then
      v_next := 'day_vote';

    when 'day_vote' then
      perform resolve_day_vote(p_room_id);
      v_winner := check_winner(p_room_id);
      v_next := case when v_winner is null
                     then 'day_result'::game_phase
                     else 'ended'::game_phase end;

    when 'day_result' then
      v_next := 'night';
      v_day  := v_day + 1;

    else
      return v_room;
  end case;

  if v_next = 'ended' then
    update rooms
    set phase = 'ended',
        status = 'finished',
        winner = v_winner,
        phase_ends_at = null
    where id = p_room_id
    returning * into v_room;

    insert into game_log (room_id, day_number, phase, kind, body)
    values (p_room_id, v_day, 'ended', 'game_over',
            jsonb_build_object('winner', v_winner));

    return v_room;
  end if;

  update rooms
  set phase = v_next,
      day_number = v_day,
      phase_ends_at = now() + make_interval(secs => phase_seconds(rooms.config, v_next))
  where id = p_room_id
  returning * into v_room;

  return v_room;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants. Same shape as 0005: the client may ask for a pause, and may not
-- reach anything that decides on its own.
-- ---------------------------------------------------------------------------

-- The two trigger functions are left alone deliberately. Postgres does not
-- check EXECUTE when a function fires as a trigger, and refuses to call a
-- trigger function any other way, so a grant on them buys nothing and a revoke
-- risks nothing but confusion.
revoke execute on function pause_cap() from anon, authenticated;

grant execute on function set_pause(uuid, boolean) to authenticated;

-- ===========================================================================
-- 0012_officer_verdict_target.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Put the investigated player's ID in the officer's morning card, so the
-- verdict can be drawn on that player's card in the grid instead of only read
-- as a sentence.
--
-- The morning grid frames the investigated player red (mafia) or green (not
-- mafia) for five seconds and then lets it go. That needs an identity the UI
-- can match against `players.id`; `target` is a nickname, and nicknames are
-- only length-checked — two players in one room may share one, so matching on
-- the name could frame the wrong card.
--
-- NO information change. `is_mafia` and `target` already told this officer
-- exactly this about exactly this player, and the row is still readable only
-- by its owner (0005's private_results policy). `target_id` names, in a form
-- the client can use, the player the officer themself chose.
--
-- The exposure tradeoff of *drawing* it on the grid is a UI decision, not a
-- rules one — see docs/GAME_DESIGN.md §2.7 rule 7.
-- ---------------------------------------------------------------------------

create or replace function resolve_night(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room          rooms;
  v_day           int;
  v_kill_target   uuid;
  v_protected     boolean := false;
  v_died          uuid;
  v_died_name     text;
  v_died_role     player_role;
  v_att_name      text;
  v_reveal        boolean;
  v_consensus_on  boolean;
  v_villagers     int := 0;
  v_con_target    uuid;
  v_con_name      text;
  v_con_has_role  boolean;
  v_flavour       text[] := array[
    'You slept badly. Somewhere a door closed twice.',
    'You heard footsteps on the stairs and then nothing at all.',
    'A dog barked until it didn''t. You lay awake a long time.',
    'Rain all night. You dreamt of someone calling your name.',
    'You woke once, certain the room was not empty. It was.',
    'A car idled outside your window for a while, then pulled away.'
  ];
begin
  select * into v_room from rooms where id = p_room_id;
  v_day := v_room.day_number;
  v_reveal := coalesce((v_room.config->>'reveal_role_on_death')::boolean, true);
  v_consensus_on :=
    coalesce((v_room.config->>'villager_consensus_reveal')::boolean, true);

  -- The mafia kill. Every living mafia holds the same target (§2.2), so this
  -- is effectively a single read; the plurality and seat-order tie-break remain
  -- only as a safety net for mixed rows. 'suspect' rows never enter this tally.
  select na.target_player_id into v_kill_target
  from night_actions na
  join players actor on actor.id = na.actor_player_id
  where na.room_id = p_room_id
    and na.day_number = v_day
    and na.action_type = 'kill'
  group by na.target_player_id
  order by count(*) desc, min(actor.seat_order) asc
  limit 1;

  if v_kill_target is not null then
    select exists (
      select 1 from night_actions
      where room_id = p_room_id
        and day_number = v_day
        and action_type = 'protect'
        and target_player_id = v_kill_target
    ) into v_protected;

    -- Read before the death is applied; the name is the same either way, but
    -- keeping it here means one code path for killed and saved alike.
    select nickname into v_att_name from players where id = v_kill_target;
  end if;

  if v_kill_target is not null and not v_protected then
    v_died := v_kill_target;
  end if;

  -- -----------------------------------------------------------------------
  -- Villager consensus (§3.2). Evaluated against who was alive DURING the
  -- night, so it runs before the death below is applied.
  -- -----------------------------------------------------------------------
  if v_consensus_on then
    select count(*) into v_villagers
    from players p
    join player_secrets ps on ps.player_id = p.id
    where p.room_id = p_room_id and p.is_alive and ps.role = 'villager';

    -- Two is the floor on purpose. With a single villager left, "all villagers
    -- agree" is just that one player's pick, which would hand them a free
    -- check every night for nothing.
    if v_villagers >= 2 then
      -- At most one group can reach the full count, so this returns either the
      -- unanimous target or nothing. A villager who submitted nothing breaks
      -- unanimity, which is intended: it has to be ALL of them.
      select na.target_player_id into v_con_target
      from night_actions na
      join players actor         on actor.id = na.actor_player_id
      join player_secrets aps    on aps.player_id = actor.id
      where na.room_id = p_room_id
        and na.day_number = v_day
        and na.action_type = 'suspect'
        and actor.is_alive
        and aps.role = 'villager'
      group by na.target_player_id
      having count(*) = v_villagers;
    end if;

    if v_con_target is not null then
      select p.nickname, ps.role <> 'villager'
        into v_con_name, v_con_has_role
      from players p
      join player_secrets ps on ps.player_id = p.id
      where p.id = v_con_target;

      insert into game_log (room_id, day_number, phase, kind, body)
      values (
        p_room_id, v_day, 'night', 'consensus_result',
        jsonb_build_object(
          'nickname',  v_con_name,
          -- The whole payload. Deliberately NOT the role: the town learns
          -- only that this player is, or is not, a plain villager.
          'has_role',  v_con_has_role,
          'villagers', v_villagers
        )
      );
    end if;
  end if;

  -- One card per living player, computed BEFORE the death is applied so the
  -- victim still receives theirs.
  insert into private_results (room_id, day_number, player_id, kind, body)
  select
    p.room_id,
    v_day,
    p.id,
    case ps.role
      when 'officer' then 'investigation'
      when 'doctor'  then 'protection'
      when 'mafia'   then 'mafia_night'
      else 'quiet'
    end,
    case ps.role
      when 'officer' then jsonb_build_object(
        'acted',     na.id is not null,
        'target',    t.nickname,
        -- Null when they abstained, so the client has nothing to frame.
        'target_id', na.target_player_id,
        'is_mafia',  coalesce(ts.role = 'mafia', false)
      )
      when 'doctor' then jsonb_build_object(
        'acted',  na.id is not null,
        'target', t.nickname,
        'saved',  coalesce(na.target_player_id = v_kill_target and v_protected, false)
      )
      when 'mafia' then jsonb_build_object(
        'target',  kt.nickname,
        'outcome', case
                     when v_kill_target is null then 'none'
                     when v_protected then 'saved'
                     else 'killed'
                   end
      )
      else jsonb_build_object(
        'text', v_flavour[1 + floor(random() * array_length(v_flavour, 1))::int]
      )
    end
  from players p
  join player_secrets ps on ps.player_id = p.id
  left join night_actions na
    on na.room_id = p.room_id and na.day_number = v_day and na.actor_player_id = p.id
  left join players t on t.id = na.target_player_id
  left join player_secrets ts on ts.player_id = t.id
  left join players kt on kt.id = v_kill_target
  where p.room_id = p_room_id and p.is_alive
  on conflict (room_id, day_number, player_id) do nothing;

  if v_died is not null then
    update players set is_alive = false where id = v_died;

    select p.nickname, ps.role into v_died_name, v_died_role
    from players p join player_secrets ps on ps.player_id = p.id
    where p.id = v_died;
  end if;

  insert into game_log (room_id, day_number, phase, kind, body)
  values (
    p_room_id, v_day, 'night', 'night_result',
    jsonb_build_object(
      'died',          v_died,
      'nickname',      v_died_name,
      'role',          case when v_reveal then v_died_role end,
      'protected',     v_kill_target is not null and v_protected,
      -- Whom the mafia went for, killed or not. Null when they reached no
      -- agreement at all, in which case there is nothing to animate.
      'attacked',      v_kill_target,
      'attacked_name', v_att_name
    )
  );
end;
$$;

-- CREATE OR REPLACE preserves grants, so 0005's revoke still holds. Restated
-- in case this ever runs on a database where 0005 has not landed.
revoke execute on function resolve_night(uuid) from anon, authenticated;

-- ===========================================================================
-- 0013_bots.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 0013_bots.sql — the host may fill empty seats with bots, and shorter clocks
--
-- A bot is an ordinary row in `players` with `is_bot` set and a user_id nobody
-- can sign in as. It is dealt a role, attacked, saved, lynched and counted by
-- exactly the code that handles everybody else; nothing in resolution knows
-- bots exist.
--
-- It plays from inside the database rather than from the host's phone, for two
-- reasons. A phone that locks would take its bots down with it, and a browser
-- that plays for four bots has to be told four roles (§2.4).
--
-- Bots play by legal random choice. They do not deduce, and they do not talk.
-- docs/GAME_DESIGN.md §3.3.
-- ---------------------------------------------------------------------------

alter table players add column if not exists is_bot boolean not null default false;

comment on column players.is_bot is
  'Seat played by the database (0013_bots.sql). Public: the table can see who '
  'is not sitting at it.';

-- ---------------------------------------------------------------------------
-- The invariant: a bot is always ready.
--
-- A trigger rather than a value written by add_bot, so rematch — which clears
-- is_ready for the whole room — does not leave the table waiting on a player
-- who has no phone to press the button on.
-- ---------------------------------------------------------------------------

create or replace function trg_bot_always_ready()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_bot then
    new.is_ready := true;
  end if;
  return new;
end;
$$;

drop trigger if exists players_bot_always_ready on players;
create trigger players_bot_always_ready
  before insert or update on players
  for each row execute function trg_bot_always_ready();

-- ---------------------------------------------------------------------------
-- add_bot / remove_bot — host only, lobby only
--
-- The name comes from the client because it is the host's language that decides
-- what a bot should be called.
-- ---------------------------------------------------------------------------

create or replace function add_bot(p_room_id uuid, p_nickname text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_count     int;
  v_seat      int;
  v_avatar    int;
begin
  -- Same lock join_room takes, so a bot and a person cannot both be given the
  -- last seat.
  select * into v_room from rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_player_id is null or v_player_id <> v_room.host_player_id then
    raise exception 'Only the host can add bots';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'The game has already started';
  end if;
  if p_nickname is null or length(btrim(p_nickname)) = 0 then
    raise exception 'Enter a name';
  end if;

  select count(*), coalesce(max(seat_order), 0) + 1
  into v_count, v_seat
  from players where room_id = p_room_id;

  if v_count >= (v_room.config->>'total_players')::int then
    raise exception 'That room is full';
  end if;

  select n into v_avatar
  from generate_series(1, 20) as n
  where n not in (select avatar_id from players where room_id = p_room_id)
  order by n
  limit 1;

  insert into players (room_id, user_id, nickname, avatar_id, seat_order, is_bot)
  values (p_room_id, gen_random_uuid(), btrim(p_nickname), v_avatar, v_seat, true);
end;
$$;

create or replace function remove_bot(p_room_id uuid, p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
begin
  select * into v_room from rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_player_id is null or v_player_id <> v_room.host_player_id then
    raise exception 'Only the host can remove bots';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'The game has already started';
  end if;

  -- `is_bot` is the guard that keeps this from being a way to kick people.
  delete from players
  where id = p_player_id and room_id = p_room_id and is_bot;
end;
$$;

-- ---------------------------------------------------------------------------
-- leave_room, unchanged from 0003 except that only a person can inherit the
-- room. A bot host could never start the game, and a lobby of nothing but bots
-- would sit there forever.
-- ---------------------------------------------------------------------------

create or replace function leave_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_next_host uuid;
begin
  if v_player_id is null then
    return;
  end if;

  select * into v_room from rooms where id = p_room_id for update;

  if v_room.status <> 'lobby' then
    raise exception 'You cannot leave a game in progress';
  end if;

  delete from players where id = v_player_id;

  -- Hand the room to the next seat rather than orphaning it.
  if v_room.host_player_id = v_player_id then
    select id into v_next_host
    from players where room_id = p_room_id and not is_bot
    order by seat_order
    limit 1;

    if v_next_host is null then
      delete from rooms where id = p_room_id;
      return;
    end if;

    update players set is_host = true where id = v_next_host;
    update rooms set host_player_id = v_next_host where id = p_room_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- The bots' turn, taken the moment a phase opens.
--
-- NIGHT. Each living bot writes its row straight away. A bot mafia writes only
-- bot rows, never a human teammate's: their screen would otherwise open with a
-- card already chosen, which no other role's does (§2.7 rule 5). If a human
-- mafia then picks, submit_night_action fans that choice out over the bots'
-- rows, so people always overrule bots. If none does, the bots' pick stands.
--
-- DAY_VOTE. Bots vote at once, in public, which leaves the people at the table
-- the last word and still lets the vote close early when they have all spoken.
--
-- DAY_DISCUSSION. With no person left alive there is nobody to discuss
-- anything, so the clock is cut to enough for the morning reveal.
-- ---------------------------------------------------------------------------

create or replace function trg_bots_play()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kill   uuid;
  v_repeat boolean :=
    coalesce((new.config->>'doctor_can_repeat_target')::boolean, false);
begin
  if new.phase = 'night' then
    select p.id into v_kill
    from players p join player_secrets ps on ps.player_id = p.id
    where p.room_id = new.id and p.is_alive and ps.role <> 'mafia'
    order by random()
    limit 1;

    insert into night_actions
      (room_id, day_number, actor_player_id, action_type, target_player_id)
    select new.id, new.day_number, b.id, action_for_role(bs.role),
           case when bs.role = 'mafia' then v_kill else pick.id end
    from players b
    join player_secrets bs on bs.player_id = b.id
    cross join lateral (
      select t.id
      from players t
      where t.room_id = new.id
        and t.is_alive
        -- A doctor may choose themselves; the others gain nothing by it.
        and (t.id <> b.id or bs.role = 'doctor')
        and not (
          bs.role = 'doctor' and not v_repeat and exists (
            select 1 from night_actions prev
            where prev.room_id = new.id
              and prev.day_number = new.day_number - 1
              and prev.actor_player_id = b.id
              and prev.target_player_id = t.id
          )
        )
      order by random()
      limit 1
    ) pick
    where b.room_id = new.id and b.is_bot and b.is_alive
    on conflict (room_id, day_number, actor_player_id) do nothing;

  elsif new.phase = 'day_vote' then
    insert into votes (room_id, day_number, voter_player_id, target_player_id)
    select new.id, new.day_number, b.id,
           -- Abstain now and then, as people do.
           case when random() < 0.15 then null else pick.id end
    from players b
    join player_secrets bs on bs.player_id = b.id
    cross join lateral (
      select t.id
      from players t join player_secrets ts on ts.player_id = t.id
      where t.room_id = new.id
        and t.is_alive
        and t.id <> b.id
        and not (bs.role = 'mafia' and ts.role = 'mafia')
      order by random()
      limit 1
    ) pick
    where b.room_id = new.id and b.is_bot and b.is_alive
    on conflict (room_id, day_number, voter_player_id) do nothing;

  elsif new.phase = 'day_discussion' then
    if not exists (
      select 1 from players
      where room_id = new.id and is_alive and not is_bot
    ) then
      update rooms
      set phase_ends_at = least(phase_ends_at, now() + interval '15 seconds')
      where id = new.id;
    end if;
  end if;

  return null;
end;
$$;

-- `when` keeps this off every other write to the row, including the ones the
-- function above and the early-finish trigger make to phase_ends_at.
drop trigger if exists rooms_bots_play on rooms;
create trigger rooms_bots_play
  after update on rooms
  for each row
  when (new.status = 'in_progress' and new.phase is distinct from old.phase)
  execute function trg_bots_play();

-- ---------------------------------------------------------------------------
-- toggle_vote_call, unchanged from 0010 except that the majority is of living
-- PEOPLE. Bots never ask for the vote, so counting them would put the petition
-- out of reach of any table with more bots than players. Mirrored in the
-- client, which draws the threshold (src/components/game/play-view.tsx).
-- ---------------------------------------------------------------------------

create or replace function toggle_vote_call(p_room_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := my_player_id(p_room_id);
  v_room      rooms;
  v_alive     boolean;
  v_count     int;
  v_living    int;
begin
  if v_player_id is null then
    raise exception 'You are not in this room';
  end if;

  select * into v_room from rooms where id = p_room_id;
  if v_room.phase <> 'day_discussion' then
    raise exception 'There is nothing to call right now';
  end if;

  select is_alive into v_alive from players where id = v_player_id;
  if not v_alive then
    raise exception 'You are out of the game';
  end if;

  if exists (
    select 1 from vote_calls
    where room_id = p_room_id
      and day_number = v_room.day_number
      and player_id = v_player_id
  ) then
    delete from vote_calls
    where room_id = p_room_id
      and day_number = v_room.day_number
      and player_id = v_player_id;
  else
    insert into vote_calls (room_id, day_number, player_id)
    values (p_room_id, v_room.day_number, v_player_id);
  end if;

  select count(*) into v_count
  from vote_calls
  where room_id = p_room_id and day_number = v_room.day_number;

  select count(*) into v_living
  from players where room_id = p_room_id and is_alive and not is_bot;

  -- Strict majority, so a tie does not cut the discussion short. Only the
  -- deadline is moved; advance_phase still does the advancing, which keeps one
  -- code path for every transition and avoids recursing from inside a write.
  if v_count * 2 > v_living then
    update rooms set phase_ends_at = now() where id = p_room_id;
  end if;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- normalize_config, unchanged from 0007 except for two defaults: the night is
-- 30s (was 45) and the discussion 90s (was 180). Mirrors DEFAULT_TIMERS in
-- src/lib/game/config.ts. Rooms that already exist keep the clocks they have.
-- ---------------------------------------------------------------------------

create or replace function normalize_config(p_config jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_timers jsonb := coalesce(p_config->'timers', '{}'::jsonb);
begin
  return jsonb_build_object(
    'total_players', (p_config->>'total_players')::int,
    'roles', jsonb_build_object(
      'mafia',   coalesce((p_config->'roles'->>'mafia')::int, 1),
      'officer', coalesce((p_config->'roles'->>'officer')::int, 1),
      'doctor',  coalesce((p_config->'roles'->>'doctor')::int, 1)
    ),
    'timers', jsonb_build_object(
      'role_reveal',    greatest(5,  least(60,  coalesce((v_timers->>'role_reveal')::int, 15))),
      'night',          greatest(15, least(180, coalesce((v_timers->>'night')::int, 30))),
      'day_discussion', greatest(30, least(600, coalesce((v_timers->>'day_discussion')::int, 90))),
      'day_vote',       greatest(15, least(180, coalesce((v_timers->>'day_vote')::int, 60))),
      'day_result',     greatest(5,  least(60,  coalesce((v_timers->>'day_result')::int, 15)))
    ),
    'reveal_role_on_death',      coalesce((p_config->>'reveal_role_on_death')::boolean, true),
    'secret_ballot',             coalesce((p_config->>'secret_ballot')::boolean, false),
    'doctor_can_repeat_target',  coalesce((p_config->>'doctor_can_repeat_target')::boolean, false),
    'villager_consensus_reveal', coalesce((p_config->>'villager_consensus_reveal')::boolean, true)
  );
end;
$$;

-- ---------------------------------------------------------------------------

grant execute on function
  add_bot(uuid, text),
  remove_bot(uuid, uuid)
  to authenticated;

-- PostgREST caches the function list; without this the first tap on "Add bot"
-- can be told the function does not exist.
notify pgrst, 'reload schema';

-- ===========================================================================
-- 0014_lock_internals.sql
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 0014_lock_internals.sql — make the resolution internals actually private
--
-- 0005, 0007, 0009, 0011 and 0012 revoke these from `anon` and
-- `authenticated`. That was not enough: Postgres also grants EXECUTE on every
-- new function to PUBLIC, which both roles belong to, so a player could still
-- call resolve_night() from a browser console and end the night on demand.
--
-- Nothing in the game loses access. The functions that call these are SECURITY
-- DEFINER and run as the owner, and so does the pg_cron watchdog.
--
-- A later migration that adds an internal function must revoke from PUBLIC
-- too. CREATE OR REPLACE keeps the privileges set here; dropping and
-- recreating a function does not.
-- ---------------------------------------------------------------------------

revoke execute on function
  resolve_night(uuid),
  resolve_day_vote(uuid),
  check_winner(uuid),
  advance_stale_rooms(),
  gen_room_code(),
  normalize_config(jsonb),
  pause_cap()
  from public, anon, authenticated;
