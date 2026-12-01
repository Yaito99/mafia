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
