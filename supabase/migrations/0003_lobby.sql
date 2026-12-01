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
