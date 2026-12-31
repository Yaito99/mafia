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
