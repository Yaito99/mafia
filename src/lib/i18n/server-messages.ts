/**
 * Translations for messages that originate in the database.
 *
 * Every mutation goes through a SECURITY DEFINER RPC, and those functions
 * `raise exception` with a finished English sentence (supabase/migrations/
 * 0003_lobby.sql, 0004_game.sql, 0008_shared_mafia_target.sql, 0013_bots.sql). The client
 * surfaces whatever came back, so the only place a locale can be applied is
 * here, on the way to the toast.
 *
 * Keyed by the exact English string rather than by an error code because that
 * is what the wire actually carries: Postgres gives no structured code for a
 * bare `raise exception`. The upside is that a message the map has not seen
 * still shows up in English instead of vanishing — adding a new `raise` to a
 * migration cannot produce a blank toast. The cost is that *rewording* an
 * existing `raise` silently drops its translation, so if you edit one of these
 * sentences in SQL, edit the key here too.
 *
 * The parametrised ones (`raise exception '% players are …', n`) arrive with
 * the value already interpolated, so they need patterns rather than keys.
 */

import type { Locale } from "@/lib/i18n/locales";
import { arabicCount, PLAYERS } from "@/lib/i18n/arabic";

/** Exact matches. English key → Arabic. */
const AR_EXACT: Record<string, string> = {
  // --- Session and identity ------------------------------------------------
  "Not signed in": "لم تسجّل الدخول",
  "Enter a name": "أدخل اسمًا",
  "Pick an avatar": "اختر صورة",
  "Someone already took that avatar": "أخذ أحدهم تلك الصورة بالفعل",

  // --- Creating and joining ------------------------------------------------
  "Could not allocate a room code, try again":
    "تعذّر إنشاء رمز غرفة، حاول مرة أخرى",
  "No room with that code": "لا توجد غرفة بهذا الرمز",
  "Room not found": "لم يتم العثور على الغرفة",
  "That room is full": "تلك الغرفة ممتلئة",
  "That game has already started": "تلك اللعبة بدأت بالفعل",
  "The game has already started": "اللعبة بدأت بالفعل",
  "You are not in this room": "أنت لست في هذه الغرفة",
  "You cannot leave a game in progress": "لا يمكنك مغادرة لعبة جارية",

  // --- Host-only actions ---------------------------------------------------
  "Only the host can change the settings": "المضيف وحده يغيّر الإعدادات",
  "Only the host can add bots": "المضيف وحده يضيف اللاعبين الآليين",
  "Only the host can remove bots": "المضيف وحده يزيل اللاعبين الآليين",
  "Only the host can start the game": "المضيف وحده يبدأ اللعبة",
  "Only the host can start a rematch": "المضيف وحده يبدأ جولة جديدة",
  "Only the host can skip ahead": "المضيف وحده يتخطّى المرحلة",
  "This phase cannot be skipped": "لا يمكن تخطّي هذه المرحلة",
  "That game is still running": "تلك اللعبة لا تزال جارية",
  "Only the host can pause the game": "المضيف وحده يوقف اللعبة",
  "There is no game to pause": "لا توجد لعبة لإيقافها",

  // --- Paused --------------------------------------------------------------
  // Raised by the trigger that freezes writes while the host has the game
  // stopped (supabase/migrations/0011_pause.sql). A player should only ever
  // see it by racing the pause, since the paused screen has nothing to press.
  "The game is paused": "اللعبة موقوفة",

  // --- Night ---------------------------------------------------------------
  "It is not night": "ليس الوقت ليلًا",
  "The night is over": "انتهى الليل",
  "You are out of the game": "أنت خارج اللعبة",
  "That player is not in this room": "ذلك اللاعب ليس في هذه الغرفة",
  // Deliberately vague in English too — a specific reason would be a role tell
  // if a neighbour glimpsed the toast. Keep the Arabic equally uninformative.
  "You can't choose that player tonight": "لا يمكنك اختيار ذلك اللاعب الليلة",

  // --- Voting --------------------------------------------------------------
  // toggle_vote_call() outside day_discussion (0010_vote_calls.sql). Reachable
  // only by racing the phase change, since the petition is not rendered
  // anywhere else.
  "There is nothing to call right now": "لا شيء يُطلب الآن",
  "Voting is not open": "التصويت ليس مفتوحًا",
  "Voting has closed": "أُغلق التصويت",
  "The dead do not vote": "الأموات لا يصوّتون",
  "That player is already out": "ذلك اللاعب خارج اللعبة بالفعل",

  // --- Morning flavour ------------------------------------------------------
  // private_results.body.text for the `quiet` kind: one of six lines picked at
  // random in SQL. Atmosphere only, and it is all a villager's card ever says,
  // so it has to read as well in Arabic as it does in English.
  "You slept badly. Somewhere a door closed twice.":
    "نمت بالكاد. في مكان ما أُغلق باب مرتين.",
  "You heard footsteps on the stairs and then nothing at all.":
    "سمعت خطوات على السلّم، ثم لا شيء على الإطلاق.",
  "A dog barked until it didn't. You lay awake a long time.":
    "نبح كلب حتى سكت. بقيت مستيقظًا وقتًا طويلًا.",
  "Rain all night. You dreamt of someone calling your name.":
    "مطر طوال الليل. حلمت بأحدهم ينادي باسمك.",
  "You woke once, certain the room was not empty. It was.":
    "استيقظت مرة، موقنًا أن الغرفة ليست فارغة. كانت فارغة.",
  "A car idled outside your window for a while, then pulled away.":
    "بقيت سيارة تدور تحت نافذتك قليلًا، ثم انطلقت.",
};

/**
 * Messages the database builds with `%` placeholders. The number is already
 * substituted by the time it reaches us, so match it back out.
 */
const AR_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /^There are already (\d+) players in the room$/,
    (m) => `هناك بالفعل ${arabicCount(Number(m[1]), PLAYERS)} في الغرفة`,
  ],
  [
    /^(\d+) players are seated but the room is set up for (\d+)$/,
    (m) =>
      `${arabicCount(Number(m[1]), PLAYERS)} على الطاولة، والغرفة مُعدّة لـ ${m[2]}`,
  ],
  [
    /^(\d+) players are not ready yet$/,
    (m) => `${arabicCount(Number(m[1]), PLAYERS)} ليسوا مستعدين بعد`,
  ],
];

/**
 * Best-effort translation. Returns `message` untouched for `en`, and for
 * anything the maps do not recognise — an English toast beats an empty one.
 */
export function translateServerMessage(
  message: string,
  locale: Locale,
): string {
  if (locale === "en") return message;

  const trimmed = message.trim();
  const exact = AR_EXACT[trimmed];
  if (exact) return exact;

  for (const [pattern, render] of AR_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) return render(match);
  }

  return message;
}
