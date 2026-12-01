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
