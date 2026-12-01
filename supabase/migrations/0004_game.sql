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
