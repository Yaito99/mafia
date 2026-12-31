/**
 * Arabic (Modern Standard). Mirrors src/lib/i18n/en.ts exactly — `Dictionary`
 * is the English object's type, so anything missing here fails to compile.
 *
 * Register: the English copy is clipped noir, so this is too. Short verbal
 * sentences, no honorifics, no softeners. Where English leans on a pun or an
 * idiom the Arabic goes for the same effect rather than the same words.
 *
 * Counted nouns go through `arabicCount` — Arabic has singular, dual, and two
 * plural cases depending on the number, so `${n} لاعبين` is wrong for most n.
 * See src/lib/i18n/arabic.ts.
 */

import { villagerCount } from "@/lib/game/config";
import {
  arabicCount,
  DOCTORS,
  MAFIOSI,
  MINUTES,
  NIGHTS,
  OFFICERS,
  PLAYERS,
  VILLAGERS,
  VOTES,
} from "@/lib/i18n/arabic";
import type { Dictionary } from "@/lib/i18n/en";

export const ar: Dictionary = {
  app: {
    name: "مافيا",
  },

  common: {
    cancel: "إلغاء",
    save: "حفظ",
    back: "رجوع",
    loading: "جارٍ التحميل",
    host: "المضيف",
    someone: "أحدهم",
  },

  language: {
    label: "اللغة",
    aria: "تغيير اللغة",
  },

  entry: {
    nameLabel: "اسمك",
    namePlaceholder: "ما يناديك به أهل الطاولة",
    codeLabel: "رمز الغرفة",
    // Latin on purpose: the code alphabet is A–Z and 2–9, and this field is
    // typed from a code read aloud across the table.
    codePlaceholder: "ABC234",
    create: "إنشاء غرفة",
    join: "الانضمام إلى غرفة",
    codeLength: "رمز الغرفة ستة أحرف",
  },

  config: {
    title: "إعدادات الغرفة",
    createHint: "يمكنك تغييرها في أي وقت قبل أن تبدأ اللعبة.",
    lobbyHint: "تغيير عدد اللاعبين يعيد توزيع الأدوار من جديد.",

    players: "اللاعبون",
    seatedHint: (seated: number) =>
      `${arabicCount(seated, PLAYERS)} على الطاولة بالفعل`,
    rangeHint: (min: number, max: number) =>
      `من ${min} إلى ${max} على الطاولة`,

    mafia: "المافيا",
    officers: "المحققون",
    doctors: "الأطباء",
    villagers: "القرويون",

    timers: "المؤقتات",
    timerLabels: {
      role_reveal: "كشف الدور",
      night: "الليل",
      day_discussion: "النقاش",
      day_vote: "التصويت",
      day_result: "النتيجة",
    },
    seconds: (n: number) => `${n} ثانية`,

    revealOnDeath: "كشف الدور عند الموت",
    secretBallot: "تصويت سرّي",
    consensusReveal: "كشف إجماع القرويين",
    doctorRepeat: "يجوز للطبيب تكرار الهدف",

    /** "8 لاعبين — 2 من المافيا، محقق واحد، طبيب واحد، 4 قرويين" */
    describe: (config) => {
      const { mafia, officer, doctor } = config.roles;
      const villagers = villagerCount(config);
      const parts = [
        arabicCount(mafia, MAFIOSI),
        officer > 0 ? arabicCount(officer, OFFICERS) : null,
        doctor > 0 ? arabicCount(doctor, DOCTORS) : null,
        arabicCount(villagers, VILLAGERS),
      ].filter(Boolean);
      // Arabic comma, and the same em dash the English copy uses.
      return `${arabicCount(config.total_players, PLAYERS)} — ${parts.join("، ")}`;
    },

    problem: (problem) => {
      switch (problem.code) {
        case "player_range":
          return `عدد اللاعبين يجب أن يكون بين ${problem.min} و${problem.max}`;
        case "needs_mafia":
          return "اللعبة تحتاج فردًا واحدًا من المافيا على الأقل";
        case "negative_roles":
          return "لا يمكن أن تكون أعداد الأدوار سالبة";
        case "mafia_majority":
          return "عدد المافيا يجب أن يكون أقل من نصف اللاعبين";
        case "max_officers":
          return `الحد الأقصى ${arabicCount(problem.max, OFFICERS)}`;
        case "max_doctors":
          return `الحد الأقصى ${arabicCount(problem.max, DOCTORS)}`;
        case "needs_villager":
          return "اللعبة تحتاج قرويًا واحدًا على الأقل";
      }
    },
  },

  lobby: {
    roomCode: "رمز الغرفة",
    copyCode: "نسخ رمز الغرفة",
    copyFailed: "تعذّر النسخ",
    copyLink: "نسخ رابط الدعوة",
    linkCopied: "تم نسخ الرابط",
    playerCount: (seated: number, total: number) =>
      `اللاعبون ${seated}/${total}`,
    // Phrased as a label rather than "N ready", which would need agreement.
    readyCount: (ready: number) => `المستعدون: ${ready}`,
    emptySeat: "فارغ",
    bot: "آلي",
    addBot: "أضف لاعبًا آليًا",
    removeBot: "إزالة اللاعب الآلي",
    botNames: [
      "سالم", "وردة", "نادر", "هند", "برهان", "سمر", "عمر", "لينا",
      "غسان", "ميرا", "داود", "أسماء", "هاني", "رنا",
    ],
    ready: "أنا مستعد",
    notReady: "غير مستعد",
    start: "ابدأ اللعبة",
    waitingForSeats: (missing: number) =>
      `في انتظار انضمام ${arabicCount(missing, PLAYERS)}`,
    waitingForReady: (unready: number) =>
      `في انتظار استعداد ${arabicCount(unready, PLAYERS)}`,
    settings: "إعدادات الغرفة",
    leave: "مغادرة الغرفة",
    notInRoom: "أنت لست في تلك الغرفة",
  },

  profile: {
    title: "ملفك",
    hint: "لا يمكن لأحد أخذ صورة يستخدمها لاعب آخر.",
    name: "الاسم",
    avatar: "الصورة",
    avatarLabel: (id: number) => `الصورة ${id}`,
    avatarTaken: (nickname: string) => `مأخوذة من ${nickname}`,
  },

  roles: {
    mafia: { label: "المافيا", nightPrompt: "اختر ضحية هذه الليلة." },
    officer: { label: "المحقق", nightPrompt: "اختر شخصًا للتحقيق معه." },
    doctor: { label: "الطبيب", nightPrompt: "اختر شخصًا لحمايته." },
    villager: { label: "القروي", nightPrompt: "اختر شخصًا تشكّ فيه." },
  },

  teams: {
    town: "أهل البلدة",
    mafia: "المافيا",
  },

  phases: {
    lobby: () => "غرفة الانتظار",
    role_reveal: () => "دورك",
    night: (day: number) => `الليلة ${day}`,
    day_discussion: (day: number) => `اليوم ${day}`,
    day_vote: (day: number) => `اليوم ${day} — التصويت`,
    day_result: (day: number) => `اليوم ${day} — الحكم`,
    ended: () => "انتهت اللعبة",
  },

  card: {
    holdToReveal: "اضغط مطوّلًا للكشف",
    revealed: "مكشوفة",
    withYou: "معك",
    teamSeparator: " · ",
  },

  play: {
    timeRemaining: "الوقت المتبقي",
    timeRemainingPaused: "الوقت المتبقي، موقوف",
    youAreOut: "أنت خارج اللعبة.",
  },

  // "You're dead" — the blunt verb, not the softened "انتقل إلى رحمة الله".
  // The register is a noir film card, and the next line says who did it.
  death: {
    title: "لقد مُت",
    byNight: "جاؤوا إليك في الليل.",
    byVote: "صوّتت البلدة على إخراجك.",
    unknown: "خرجت من اللعبة.",
    rule: "ابقَ على الطاولة. راقب، ولا تقل شيئًا — لا كلمة ولا نظرة.",
    watch: "تابع ما تبقّى",
  },

  voteCall: {
    call: "اطلب التصويت",
    called: "طلبت التصويت",
  },

  sound: {
    label: "الصوت",
  },

  pause: {
    action: "أوقف اللعبة",
    paused: "موقوفة",
    // "You stopped the clock" — the Arabic keeps the clock as the object, since
    // "أوقفت اللعبة" would read as having ended it.
    stoppedByYou: "أوقفت الوقت.",
    stoppedBy: (host: string) => `${host} أوقف الوقت.`,
    theHost: "المضيف",
    elapsed: "مدة التوقف",
    resume: "متابعة",
    waiting: "في انتظار أن يُعيد تشغيلها.",
    cap: (minutes: number) =>
      `الوقت محفوظ كما هو. بعد ${arabicCount(minutes, MINUTES)} تمضي اللعبة من تلقاء نفسها.`,
  },

  night: {
    chooseAPlayer: "اختر لاعبًا",
    chosen: "تم الاختيار",
    tapToChoose: "اضغط للاختيار",
    previousPlayer: "اللاعب السابق",
    nextPlayer: "اللاعب التالي",
  },

  vote: {
    abstain: "امتناع",
  },

  morning: {
    didNotInvestigate: "لم تحقّق مع أحد.",
    isMafia: (target: string) => `${target} من المافيا.`,
    isNotMafia: (target: string) => `${target} ليس من المافيا.`,
    protectedNobody: "لم تحمِ أحدًا.",
    protectedSaved: (target: string) =>
      `جاؤوا من أجل ${target}. كنت هناك. ${target} نجا.`,
    protectedQuiet: (target: string) =>
      `بقيت مع ${target} الليل كله. لم يأتِ أحد.`,
    mafiaNoAgreement: "لم يحصل اتفاق. لم يُمسّ أحد.",
    mafiaBlocked: (target: string) =>
      `ذهبتم إلى ${target}. سبقكم أحدهم — لقد نجا.`,
    mafiaKilled: (target: string) => `${target} ميت.`,
    sleptFallback: "نمت، إلى حدٍّ ما.",
  },

  /**
   * Bare "مافيا" rather than the "المافيا" the rest of the file uses: this is
   * a label stamped on a card, not a sentence about the faction, and the
   * definite article reads as the start of one that never arrives.
   */
  verdict: {
    mafia: "مافيا",
    innocent: "بريء",
  },

  reveal: {
    srSurvived: (name: string) => `تعرّض ${name} لهجوم ونجا.`,
    srKilled: (name: string) => `قُتل ${name}.`,
    srLynched: (name: string) => `أُلقي ${name} في البئر.`,
  },

  log: {
    empty: "لم يحدث شيء بعد. لن يدوم ذلك.",

    headerNight: (day: number) => `الليلة ${day}`,
    headerConsensus: (day: number) => `الليلة ${day} — أجمع أهل البلدة`,
    headerDay: (day: number) => `اليوم ${day}`,
    headerFinal: "النهاية",

    nightProtected: "تعرّض أحدهم لهجوم ونجا. الطبيب استحقّ مكانه.",
    nightNobody: "لم يمت أحد. ولن يقول أحد لماذا.",
    nightKilled: (who: string) => `قُتل ${who}.`,
    nightKilledAs: (who: string, role: string) => `قُتل ${who}. كان ${role}.`,

    consensusHasRole: (who: string) =>
      `أجمع القرويون على ${who}. ${who} ليس قرويًا عاديًا — هناك دور خلف ذلك الوجه. أيّ دور؟ لا أحد يعرف.`,
    consensusPlain: (who: string) =>
      `أجمع القرويون على ${who}. ${who} قروي عادي، لا أكثر.`,

    lynchTied: "تعادل التصويت. لم يُخرَج أحد.",
    lynchNoAgreement: "لم يتّفق أهل البلدة. لم يُخرَج أحد.",
    lynchOut: (who: string, votes: number) =>
      `أُخرج ${who} بفارق ${arabicCount(votes, VOTES)}.`,
    lynchOutAs: (who: string, votes: number, role: string) =>
      `أُخرج ${who} بفارق ${arabicCount(votes, VOTES)}. كان ${role}.`,

    overMafia: "المافيا تسيطر على البلدة.",
    overTown: "البلدة نظيفة.",
  },

  end: {
    afterNights: (nights: number) => `بعد ${arabicCount(nights, NIGHTS)}`,
    over: "انتهت",
    win: (team: string) => `فوز ${team}`,
    gameOver: "انتهت اللعبة",
    survived: "نجا",
    died: "مات",
    playAgain: "العب مرة أخرى",
    waitingForHost: "في انتظار أن يوزّع المضيف من جديد.",
    backToStart: "العودة إلى البداية",
  },

  stepper: {
    decrease: (label: string) => `إنقاص ${label}`,
    increase: (label: string) => `زيادة ${label}`,
  },

  errors: {
    generic: "حدث خطأ ما",
    noSession:
      "تعذّر بدء الجلسة. هل تمكين تسجيل الدخول المجهول مُفعَّل في Supabase؟",
  },
};
