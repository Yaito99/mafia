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
