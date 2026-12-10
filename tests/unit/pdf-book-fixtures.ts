import type {
  Block,
  Exercise,
  Group,
  SessionContentV3,
  Step,
} from "@/domain/training/blocks/schema";
import type { BookInput, BookSessionInput, BookWeekInput } from "@/domain/training/pdf/book";
import { EMPTY_FICHES } from "@/domain/training/pdf/fiche-settings";

// Données du livre PDF (tranche 6) : séances en blocs, semaines et programme, tels que la version
// publiée, le brouillon ou le modèle les donnent au PDF.

export const SQUAT = "11111111-1111-4111-8111-111111111111";
export const BENCH = "22222222-2222-4222-8222-222222222222";

export const blocks = (sport: SessionContentV3["sport"], items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport,
  items,
});

export const runFor = (id: string, seconds: number, zone = 2): Step => ({
  id,
  t: "step",
  role: "work",
  measure: { type: "time", seconds },
  target: { type: "hr", zone },
});
export const runDistance = (id: string, meters: number, paceSec: number): Step => ({
  id,
  t: "step",
  role: "work",
  measure: { type: "distance", meters },
  target: { type: "pace", fromSecPerKm: paceSec, toSecPerKm: paceSec },
});
export const jog = (id: string, meters: number): Step => ({
  id,
  t: "step",
  role: "recovery",
  measure: { type: "distance", meters },
});
export const repeat = (id: string, times: number, items: Block[]): Group => ({
  id,
  t: "group",
  format: "repeat",
  times,
  items,
});
export const lift = (
  id: string,
  name: string,
  options: Partial<Exercise> & { pct?: number; reps?: number; count?: number } = {},
): Exercise => {
  const { pct, reps = 8, count = 4, ...rest } = options;
  return {
    id,
    t: "exercise",
    name,
    loadMode: pct !== undefined ? "pct" : "kg",
    sets: Array.from({ length: count }, () =>
      pct !== undefined
        ? { type: "normal" as const, repsMin: reps, pct }
        : { type: "normal" as const, repsMin: reps, kg: 60 },
    ),
    ...rest,
  };
};

export const easyRun = (key: string, minutes = 45): BookSessionInput => ({
  key,
  title: "Footing",
  content: blocks("running", [runFor(`${key}-r`, minutes * 60)]),
  durationMinutes: minutes,
  day: null,
  moment: null,
  time: null,
  date: null,
});

export const intervals = (key: string): BookSessionInput => ({
  key,
  title: "Fractionné 300 m",
  content: blocks("running", [
    runFor(`${key}-w`, 900),
    repeat(`${key}-x`, 8, [runDistance(`${key}-a`, 300, 225), jog(`${key}-b`, 100)]),
  ]),
  durationMinutes: 70,
  day: null,
  moment: null,
  time: null,
  date: null,
});

export const force = (key: string, pct = 70): BookSessionInput => ({
  key,
  title: "Force et gainage",
  content: blocks("strength", [
    lift(`${key}-s`, "Squat", { exerciseId: SQUAT, pct, restSec: 120 }),
    lift(`${key}-b`, "Développé couché", { exerciseId: BENCH, pct }),
  ]),
  durationMinutes: 24,
  day: null,
  moment: null,
  time: null,
  date: null,
});

export const on = (
  session: BookSessionInput,
  day: BookSessionInput["day"],
  extra: Partial<BookSessionInput> = {},
): BookSessionInput => ({ ...session, day, ...extra });

export const week = (
  index: number,
  sessions: BookSessionInput[],
  extra: Partial<BookWeekInput> = {},
) => ({ index, name: null, light: false, fixed: true, sessions, ...extra }) satisfies BookWeekInput;

export const book = (extra: Partial<BookInput> = {}): BookInput => ({
  title: "Prépa 10 km",
  athleteName: "Inès Martin",
  version: 2,
  startDate: "2026-11-30",
  sessionsPerWeek: 3,
  weeks: [
    week(1, [on(easyRun("w1-a"), "mon"), on(force("w1-b"), "wed"), on(intervals("w1-c"), "sat")], {
      name: "Reprise",
    }),
    week(2, [on(easyRun("w2-a"), "tue")]),
  ],
  fiches: EMPTY_FICHES,
  reperes: null,
  hyroxDivision: null,
  ...extra,
});

export const hyroxSession = (
  key: string,
  extra: Partial<SessionContentV3> = {},
): BookSessionInput => ({
  key,
  title: "Simulation Hyrox",
  content: {
    ...blocks("hyrox", [
      {
        id: `${key}-p`,
        t: "step",
        role: "work",
        station: "sled_push",
        sets: 4,
        measure: { type: "distance", meters: 12.5 },
        load: { type: "official" },
      },
    ]),
    ...extra,
  },
  durationMinutes: 60,
  day: null,
  moment: null,
  time: null,
  date: null,
});

// Une séance de musculation de `count` exercices (pour remplir une feuille A4).
export const bigForce = (key: string, count: number, title = `Force ${key}`): BookSessionInput => ({
  key,
  title,
  content: blocks(
    "strength",
    Array.from({ length: count }, (_, i) =>
      lift(`${key}-${i}`, `Exercice ${i + 1}`, { restSec: 90, note: "Contrôle la descente" }),
    ),
  ),
  durationMinutes: 50,
  day: null,
  moment: null,
  time: null,
  date: null,
});

// Une séance de musculation : un EMOM de 12 minutes avec « SDT barre » (fiche « Abréviations »).
export const sdtEmom = (key: string): BookSessionInput => ({
  key,
  title: "Force",
  content: blocks("strength", [
    {
      id: `${key}-e`,
      t: "group",
      format: "emom",
      minutes: 12,
      items: [lift(`${key}-d`, "SDT barre", { count: 1, reps: 5 })],
    },
  ]),
  durationMinutes: 30,
  day: null,
  moment: null,
  time: null,
  date: null,
});
