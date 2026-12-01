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
