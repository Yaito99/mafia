/**
 * Preflight check for the Supabase backend.
 *
 * Answers, in order: can we reach the project, is anonymous sign-in on, have
 * the migrations landed, and is role secrecy actually enforced. Run it after
 * any change to the SQL in supabase/migrations/.
 *
 *   npm run check:db
 *
 * Reads .env.local directly rather than relying on a loader, and never prints
 * key material.
 */

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const TABLES = [
  "rooms",
  "players",
  "player_secrets",
  "night_actions",
  "votes",
  "game_log",
  "private_results",
  "vote_calls",
];

/** A room and player that do not exist, so every probe below is refused. */
const NOBODY = "00000000-0000-0000-0000-000000000000";
const ROOM = { p_room_id: NOBODY };

/**
 * Each function with its real argument names. PostgREST looks a function up by
 * name AND arguments, so leaving them out reports a function that exists as
 * missing. The values are ones the function itself rejects.
 */
const RPCS = {
  server_now: {},
  create_room: { p_nickname: "", p_avatar_id: 0, p_config: null },
  join_room: { p_code: "", p_nickname: "" },
  set_profile: { ...ROOM, p_nickname: "", p_avatar_id: 0 },
  toggle_ready: ROOM,
  update_config: { ...ROOM, p_config: null },
  leave_room: ROOM,
  start_game: ROOM,
  rematch: ROOM,
  submit_night_action: { ...ROOM, p_target_player_id: NOBODY },
  cast_vote: { ...ROOM, p_target_player_id: null },
  toggle_vote_call: ROOM,
  advance_phase: ROOM,
  force_advance: ROOM,
  set_pause: { ...ROOM, p_paused: false },
  my_mafia_team: ROOM,
  final_roles: ROOM,
  add_bot: { ...ROOM, p_nickname: "" },
  remove_bot: { ...ROOM, p_player_id: NOBODY },
};

function loadEnv(path) {
  const env = {};
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return env;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = { ...loadEnv(".env.local"), ...loadEnv(".env") };
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const pass = (m) => console.log(`  PASS  ${m}`);
const fail = (m) => console.log(`  FAIL  ${m}`);
const info = (m) => console.log(`        ${m}`);

let failures = 0;
const problems = [];

function record(ok, message, remedy) {
  if (ok) {
    pass(message);
  } else {
    fail(message);
    failures += 1;
    if (remedy) problems.push(remedy);
  }
}

console.log("\nSupabase preflight\n");

if (!url || !key) {
  fail("env");
  info("Missing NEXT_PUBLIC_SUPABASE_URL or a browser key in .env.local.");
  info("Copy .env.local.example to .env.local and fill it in.");
  process.exit(1);
}
pass(`env (${new URL(url).host}, ${key.slice(0, 14)}…)`);

/**
 * supabase-js builds a RealtimeClient during createClient(), which needs a
 * global WebSocket — absent before Node 22. This script only makes REST calls,
 * so hand it a transport that refuses to be used rather than pulling in `ws`.
 * (The browser app is unaffected; browsers have WebSocket natively.)
 */
class UnusedWebSocket {
  constructor() {
    throw new Error("check-supabase.mjs does not use Realtime");
  }
}

const sb = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { transport: UnusedWebSocket },
});

// --- 1. anonymous sign-in --------------------------------------------------

const { data: auth, error: authError } = await sb.auth.signInAnonymously();

record(
  Boolean(auth?.user) && !authError,
  `anonymous sign-in${auth?.user ? ` (uid ${auth.user.id.slice(0, 8)}…)` : ""}`,
  "Enable it: Dashboard -> Authentication -> Sign In / Providers -> Anonymous sign-ins.",
);
if (authError) info(authError.message);

// Everything below needs a session, because every policy keys off auth.uid().
if (!auth?.user) {
  console.log("\nStopping: nothing else can be checked without a session.\n");
  for (const p of problems) console.log(`  -> ${p}`);
  process.exit(1);
}

// --- 2. migrations ---------------------------------------------------------

const { data: now, error: nowError } = await sb.rpc("server_now");
record(
  Boolean(now) && !nowError,
  "migrations applied (server_now responds)",
  "Run supabase/migrations/0001..0006 in order. See supabase/README.md.",
);
if (nowError) info(nowError.message);

if (now) {
  const skewMs = Math.abs(Date.parse(now) - Date.now());
  info(`clock skew vs server: ${skewMs}ms`);
}

// --- 3. tables + RLS -------------------------------------------------------

const missingTables = [];
for (const table of TABLES) {
  const { error } = await sb.from(table).select("*").limit(1);
  // An empty result is the expected pass: RLS filters everything out for a
  // brand-new user who is not a member of any room.
  if (error && /does not exist|schema cache/i.test(error.message)) {
    missingTables.push(table);
  }
}
record(
  missingTables.length === 0,
  `tables reachable (${TABLES.length})`,
  missingTables.length
    ? `Missing tables: ${missingTables.join(", ")}. Re-run 0001_schema.sql.`
    : null,
);
if (missingTables.length) info(`missing: ${missingTables.join(", ")}`);

// --- 4. functions ----------------------------------------------------------

const missingRpcs = [];
for (const [fn, args] of Object.entries(RPCS)) {
  // A missing function reports PGRST202 ("could not find the function"),
  // whereas an existing one answers or raises from inside. Only the former
  // means it isn't there.
  const { error } = await sb.rpc(fn, args);
  if (error && error.code === "PGRST202") missingRpcs.push(fn);
}
record(
  missingRpcs.length === 0,
  `functions present (${Object.keys(RPCS).length})`,
  missingRpcs.length
    ? `Missing functions: ${missingRpcs.join(", ")}. Run the newest files in supabase/migrations/ (add_bot and remove_bot are 0013_bots.sql).`
    : null,
);
if (missingRpcs.length) info(`missing: ${missingRpcs.join(", ")}`);

// --- 5. role secrecy -------------------------------------------------------

// A fresh user belongs to no room, so both of these must come back empty. If
// player_secrets leaks even one row here, RLS is wrong and nothing built on top
// of it can be trusted. docs/GAME_DESIGN.md §2.4.
const { data: secrets } = await sb.from("player_secrets").select("*");
record(
  Array.isArray(secrets) && secrets.length === 0,
  "player_secrets is not readable by a non-member",
  "RLS is not enforcing role secrecy. Re-run 0005_rls.sql and re-check.",
);

const { data: players } = await sb.from("players").select("*");
record(
  Array.isArray(players) && players.length === 0,
  "players is not readable by a non-member",
  "RLS is not filtering players. Re-run 0005_rls.sql.",
);

// Internals must refuse a player outright. check_winner stands in for the rest:
// it only reads, so asking is harmless even where the answer is wrongly yes.
const { error: internalError } = await sb.rpc("check_winner", ROOM);
record(
  // 42501 is "permission denied". Any other error proves nothing.
  internalError?.code === "42501",
  "resolution internals are not callable by a player",
  "Players can call resolve_night() directly. Run 0014_lock_internals.sql.",
);

// The column must not exist at all — role lives in a separate table.
const { error: roleColError } = await sb.from("players").select("role").limit(1);
record(
  Boolean(roleColError),
  "players has no role column",
  "A role column on players would be exposed to Realtime. See 0001_schema.sql.",
);

await sb.auth.signOut();

// --- summary ---------------------------------------------------------------

console.log();
if (failures === 0) {
  console.log("All checks passed. Run `npm run dev`.\n");
  process.exit(0);
}

console.log(`${failures} check(s) failed. To fix:\n`);
for (const p of problems) console.log(`  -> ${p}`);
console.log();
process.exit(1);
