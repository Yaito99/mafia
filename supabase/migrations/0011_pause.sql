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
