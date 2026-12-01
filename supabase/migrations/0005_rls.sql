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
