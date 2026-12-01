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
