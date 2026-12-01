/**
 * Dev-only bot players, so the game loop can be tested without five phones.
 *
 *   npm run bots -- ABC234        # 4 bots (default)
 *   npm run bots -- ABC234 7      # 7 bots
 *
 * Each bot is a real, separate anonymous user that joins over the same
 * PostgREST API as a browser — no privileged key, no RLS bypass. So this
 * exercises the actual rules: a bot can only submit a night action its role
 * permits, cannot read anyone else's role, and gets rejected by exactly the
 * same functions a cheating player would hit.
 *
 * They poll rather than subscribe, because Node 20 has no native WebSocket.
 *
 * You drive one browser as the host; the bots fill the remaining seats, ready
 * up, act every night, and vote every day.
 */

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const NAMES = [
  "Sal", "Rosa", "Nico", "Ida", "Bruno", "Vera", "Otto", "Lena",
  "Gus", "Mira", "Dov", "Esme", "Hank", "Ruth",
];

const POLL_MS = 1500;

class UnusedWebSocket {
  constructor() {
    throw new Error("bots.mjs does not use Realtime");
  }
}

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

const code = (process.argv[2] ?? "").toUpperCase().trim();
const count = Number(process.argv[3] ?? 4);

if (!url || !key) {
  console.error("Missing Supabase env. See .env.local.example.");
  process.exit(1);
}
if (!/^[A-Z0-9]{6}$/.test(code)) {
  console.error("Usage: npm run bots -- <ROOM_CODE> [count]");
  process.exit(1);
}
if (!Number.isInteger(count) || count < 1 || count > 14) {
  console.error("Bot count must be 1-14.");
  process.exit(1);
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const log = (name, msg) => console.log(`  ${name.padEnd(6)} ${msg}`);

class Bot {
  constructor(name) {
    this.name = name;
    // persistSession:false keeps each session in this instance's memory, so
    // every bot is a distinct auth.uid() rather than sharing one.
    this.sb = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: true },
      realtime: { transport: UnusedWebSocket },
    });
    this.room = null;
    this.me = null;
    this.role = null;
    this.actedOn = null; // day_number we already submitted a night action for
    this.votedOn = null;
  }

  async join() {
    const { error: authError } = await this.sb.auth.signInAnonymously();
    if (authError) throw new Error(`sign-in failed: ${authError.message}`);

    const { error } = await this.sb.rpc("join_room", {
      p_code: code,
      p_nickname: this.name,
    });
    if (error) throw new Error(error.message);
    log(this.name, "joined");
  }

  async refresh() {
    const { data: room } = await this.sb
      .from("rooms")
      .select("*")
      .eq("code", code)
      .maybeSingle();
    if (!room) return false;

    const prevPhase = this.room?.phase;
    const prevDay = this.room?.day_number;
    this.room = room;

    const { data: players } = await this.sb
      .from("players")
      .select("*")
      .eq("room_id", room.id);
    this.players = players ?? [];

    const uid = (await this.sb.auth.getUser()).data.user?.id;
    this.me = this.players.find((p) => p.user_id === uid) ?? null;

    if (!this.role && room.status !== "lobby") {
      const { data } = await this.sb
        .from("player_secrets")
        .select("role")
        .maybeSingle();
      if (data?.role) {
        this.role = data.role;
        log(this.name, `dealt ${data.role}`);
      }
    }

    if (room.phase !== prevPhase || room.day_number !== prevDay) {
      this.actedOn = null;
      this.votedOn = null;
    }
    return true;
  }

  /** Candidate targets, best-effort filtered by what the rules allow. */
  targets() {
    const living = this.players.filter((p) => p.is_alive);
    if (this.role === "mafia" || this.role === "officer") {
      // Cannot target self. Mafia also cannot target mafia, but a bot does not
      // know who they are from `players` alone — a rejection handles it.
      return living.filter((p) => p.id !== this.me.id);
    }
    return living;
  }

  async act() {
    const room = this.room;
    if (!room || !this.me) return;

    // Keep the clock moving even with no browser watching. Idempotent: the
    // function re-checks the deadline under a row lock.
    if (room.phase_ends_at && Date.parse(room.phase_ends_at) <= Date.now()) {
      await this.sb.rpc("advance_phase", { p_room_id: room.id });
      return;
    }

    if (room.phase === "lobby") {
      if (!this.me.is_ready) {
        const { error } = await this.sb.rpc("toggle_ready", {
          p_room_id: room.id,
        });
        if (!error) log(this.name, "ready");
      }
      return;
    }

    if (room.phase === "night" && this.me.is_alive) {
      if (this.actedOn === room.day_number) return;
      // Every living player submits every night, villagers included — the
      // decoy is what makes taps uninformative. docs/GAME_DESIGN.md §2.7.
      const options = [...this.targets()];
      while (options.length) {
        const target = options.splice(
          Math.floor(Math.random() * options.length),
          1,
        )[0];
        const { error } = await this.sb.rpc("submit_night_action", {
          p_room_id: room.id,
          p_target_player_id: target.id,
        });
        if (!error) {
          this.actedOn = room.day_number;
          log(this.name, `night ${room.day_number}: chose ${target.nickname}`);
          return;
        }
        // Rejected (own mafia, repeat doctor target, …) — try another.
      }
      return;
    }

    if (room.phase === "day_vote" && this.me.is_alive) {
      if (this.votedOn === room.day_number) return;
      const others = this.players.filter(
        (p) => p.is_alive && p.id !== this.me.id,
      );
      // Abstain sometimes, so ties and no-lynch days actually get exercised.
      const target = Math.random() < 0.15 ? null : pick(others);
      const { error } = await this.sb.rpc("cast_vote", {
        p_room_id: room.id,
        p_target_player_id: target?.id ?? null,
      });
      if (!error) {
        this.votedOn = room.day_number;
        log(this.name, `voted ${target ? target.nickname : "abstain"}`);
      }
    }
  }
}

// ---------------------------------------------------------------------------

const names = NAMES.slice(0, count);
const bots = names.map((n) => new Bot(n));

console.log(`\nJoining ${code} with ${count} bot(s)\n`);

for (const bot of bots) {
  try {
    await bot.join();
  } catch (e) {
    console.error(`  ${bot.name.padEnd(6)} could not join: ${e.message}`);
    if (/full/i.test(e.message)) {
      console.error(
        `\n  The room only has seats for its configured player count.` +
          `\n  Set Players to ${count + 1} in room settings, then rerun.\n`,
      );
      process.exit(1);
    }
  }
}

console.log("\nWatching. Ctrl+C to stop.\n");

let lastBanner = "";
for (;;) {
  for (const bot of bots) {
    try {
      if (await bot.refresh()) await bot.act();
    } catch (e) {
      log(bot.name, `error: ${e.message}`);
    }
  }

  const room = bots[0]?.room;
  if (room) {
    const banner = `${room.phase} (day ${room.day_number})`;
    if (banner !== lastBanner) {
      console.log(`\n--- ${banner} ---`);
      lastBanner = banner;
    }
    if (room.status === "finished") {
      console.log(`\nGame over: ${room.winner} win.\n`);
      process.exit(0);
    }
  }

  await new Promise((r) => setTimeout(r, POLL_MS));
}
