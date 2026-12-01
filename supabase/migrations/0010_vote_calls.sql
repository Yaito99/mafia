-- ---------------------------------------------------------------------------
-- "Call the vote" becomes a petition instead of a host button.
--
-- Any living player may ask to end the discussion early. The count is public
-- and live, so the table can see the room turning without anyone saying so.
-- Once a strict majority of the living have called it, the discussion clock is
-- set to now() and the normal advance path takes over.
--
-- Replaces the host-only skip in the UI. force_advance() is left in place as a
-- host override, but it is no longer the primary way a discussion ends.
--
-- Safe for the day only. There is deliberately no night equivalent: ending the
-- night early leaks deliberation time to a table that can watch each other.
-- docs/GAME_DESIGN.md §2.7 rule 2.
-- ---------------------------------------------------------------------------

create table if not exists vote_calls (
  room_id    uuid not null references rooms(id) on delete cascade,
  day_number int  not null,
  player_id  uuid not null references players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, day_number, player_id)
);

create index if not exists vote_calls_room_day_idx
  on vote_calls (room_id, day_number);

alter table vote_calls enable row level security;

-- Clients read only; the toggle below is the only way to write.
revoke all on table vote_calls from anon, authenticated;
grant select on table vote_calls to authenticated;

drop policy if exists vote_calls_select_room on vote_calls;
create policy vote_calls_select_room on vote_calls
  for select to authenticated
  using (is_room_member(room_id));

-- ---------------------------------------------------------------------------
-- toggle_vote_call
--
-- Idempotent per player: calling it again withdraws. Returns the new count so
-- a client can render immediately without waiting for Realtime.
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
  from players where room_id = p_room_id and is_alive;

  -- Strict majority, so a tie does not cut the discussion short. Only the
  -- deadline is moved; advance_phase still does the advancing, which keeps one
  -- code path for every transition and avoids recursing from inside a write.
  if v_count * 2 > v_living then
    update rooms set phase_ends_at = now() where id = p_room_id;
  end if;

  return v_count;
end;
$$;

grant execute on function toggle_vote_call(uuid) to authenticated;

-- Live count for everyone without polling. replica identity full so RLS can be
-- evaluated against DELETE payloads too — withdrawing has to propagate.
alter table vote_calls replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'vote_calls'
     )
  then
    alter publication supabase_realtime add table vote_calls;
  end if;
end;
$$;

-- Stale rows from finished days are harmless but pointless; a rematch resets
-- the room, so clear them with it.
create or replace function rematch_clear_vote_calls()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'lobby' and old.status is distinct from 'lobby' then
    delete from vote_calls where room_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rematch_clear_vote_calls on rooms;
create trigger trg_rematch_clear_vote_calls
  after update of status on rooms
  for each row execute function rematch_clear_vote_calls();
