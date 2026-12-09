import { hyroxStationLabels } from "../hyrox-official";
import type { AimDefaults } from "../program-plan";
import { HYROX_STATIONS, type HyroxStation } from "../session-ids";
import {
  exerciseBlock,
  makeInsert,
  sportStep,
  stationStep,
  type InsertContext,
  type InsertKind,
} from "./factory";
import { COMMON_EXERCISES, wordKey, type LearnedWord } from "./parse";
import {
  sportLabels,
  type Block,
  type Group,
  type GroupFormat,
  type Sport,
  type Step,
} from "./schema";
import { formatDistance, formatDuration, stepName, targetText } from "./text";

// La bibliothèque d'une séance (tranche 3, maquette libSections, libMake, filterLib) : étapes façon
// Garmin, exercices de la Bibliothèque, formats, stations Hyrox, autres sports et texte libre, rangés
// selon le sport de la séance. Toucher ajoute à la fin (ou dans le groupe choisi) ; un format ouvre
// d'abord le choix de ses exercices.

export type LibIcon =
  | "flame"
  | "footprints"
  | "activity"
  | "pause"
  | "wind"
  | "repeat"
  | "dumbbell"
  | "link"
  | "rotate"
  | "timer"
  | "flag"
  | "text";
export type LibItem = { key: string; label: string; detail: string; icon: LibIcon; search: string };
export type LibSectionId = "steps" | "exercises" | "formats" | "stations" | "sports" | "free";
export type LibSection = { id: LibSectionId; title: string; items: LibItem[] };
export type LibraryExercise = {
  id: string;
  name: string;
  meta: string;
  search: string;
  timed?: boolean;
};
export type LibraryContext = {
  sport: Sport;
  sportName?: string;
  aims: AimDefaults;
  learned: LearnedWord[];
  exercises: LibraryExercise[];
};

// Avec une recherche : au plus 60 exercices de la Bibliothèque.
export const EXERCISES_MATCHED = 60;

const OTHER_SPORTS: Sport[] = ["cycling", "swimming", "rope", "mobility", "walking"];

const item = (key: string, label: string, detail: string, icon: LibIcon): LibItem => ({
  key,
  label,
  detail,
  icon,
  search: wordKey(label),
});

function measureShort(step: Step): string {
  const { measure } = step;
  switch (measure.type) {
    case "time":
      return formatDuration(measure.seconds);
    case "distance":
      return formatDistance(measure.meters);
    case "reps":
      return `${measure.reps} reps`;
    case "count":
      return `× ${measure.count}`;
    case "open":
      return "";
  }
}

const stepDetail = (step: Step) =>
  [measureShort(step), step.target ? targetText(step.target) : null].filter(Boolean).join(" · ");

function repeatDetail(group: Group): string {
  const [work, rest] = group.items;
  const effort = work?.t === "step" ? measureShort(work) : "";
  const recovery = rest?.t === "step" ? `, récup ${measureShort(rest)}` : "";
  return `${group.times ?? 1} × ${effort}${recovery}`;
}

const insertContext = (ctx: LibraryContext): InsertContext => ({
  sport: ctx.sport,
  ...(ctx.sportName ? { sportName: ctx.sportName } : {}),
  aims: ctx.aims,
});

function stepsSection(ctx: LibraryContext): LibSection {
  const ictx = insertContext(ctx);
  const first = (kind: InsertKind) => makeInsert(kind, ictx)[0] as Block;
  const warm = first("warmup") as Step;
  const work = first("step") as Step;
  const recovery = first("recovery") as Step;
  const cool = first("cooldown") as Step;
  const repeat = first("repeat") as Group;
  const workName =
    ctx.sport === "other" && ctx.sportName ? ctx.sportName : stepName(work, ctx.sport);
  const runs = ctx.sport === "running" || ctx.sport === "hyrox" || ctx.sport === "strength";
  return {
    id: "steps",
    title: "Étapes",
    items: [
      item("step:warmup", "Échauffement", stepDetail(warm), "flame"),
      item("step:work", workName, stepDetail(work), runs ? "footprints" : "activity"),
      item("step:recovery", "Récup", stepDetail(recovery), "pause"),
      item("step:cooldown", "Retour au calme", stepDetail(cool), "wind"),
      item("step:repeat", "Répétition", repeatDetail(repeat), "repeat"),
    ],
  };
}

function exercisesSection(ctx: LibraryContext, query: string): LibSection {
  const byKey = new Map<string, LibraryExercise>();
  for (const exercise of ctx.exercises) {
    const key = wordKey(exercise.name);
    if (!byKey.has(key)) byKey.set(key, exercise);
  }
  const seen = new Set<string>();
  const items: LibItem[] = [];
  const add = (name: string, known?: LibraryExercise) => {
    const key = wordKey(name);
    if (seen.has(key)) return;
    seen.add(key);
    const found = known ?? byKey.get(key);
    items.push(
      found
        ? {
            ...item(`exid:${found.id}:${found.name}`, found.name, found.meta, "dumbbell"),
            search: key,
          }
        : item(`ex:${name}`, name, "", "dumbbell"),
    );
  };
  const learned = ctx.learned.filter((word) => word.kind === "exercise").map((word) => word.name);
  if (!query) {
    [...COMMON_EXERCISES, ...learned].forEach((name) => add(name));
    return { id: "exercises", title: "Exercices", items };
  }
  [...COMMON_EXERCISES, ...learned]
    .filter((name) => wordKey(name).includes(query))
    .forEach((name) => add(name));
  for (const exercise of ctx.exercises) {
    if (items.length >= EXERCISES_MATCHED) break;
    if (exercise.search.includes(query) || wordKey(exercise.name).includes(query)) {
      add(exercise.name, exercise);
    }
  }
  return { id: "exercises", title: "Exercices", items };
}

const FORMATS: LibSection = {
  id: "formats",
  title: "Formats",
  items: [
    item("format:superset", "Superset", "enchaînés", "link"),
    item("format:circuit", "Circuit", "des tours", "rotate"),
    item("format:emom", "EMOM", "chaque minute", "timer"),
    item("format:amrap", "AMRAP", "max de tours", "timer"),
    item("format:fortime", "For time", "au plus vite", "timer"),
  ],
};

function stationsSection(): LibSection {
  return {
    id: "stations",
    title: "Stations Hyrox",
    items: HYROX_STATIONS.map((station) =>
      item(
        `st:${station}`,
        hyroxStationLabels[station],
        measureShort(stationStep(station)),
        "flag",
      ),
    ),
  };
}

function sportsSection(ctx: LibraryContext): LibSection {
  const seen = new Set<string>();
  const items: LibItem[] = [];
  const add = (key: string, label: string) => {
    const k = wordKey(label);
    if (seen.has(k)) return;
    seen.add(k);
    items.push(item(key, label, "30 min · Z2", "activity"));
  };
  OTHER_SPORTS.forEach((sport) => add(`sp:${sport}`, sportLabels[sport]));
  ctx.learned
    .filter((word) => word.kind === "sport")
    .forEach((word) => add(`sp:other:${word.name}`, word.name));
  if (ctx.sport === "other" && ctx.sportName) add(`sp:other:${ctx.sportName}`, ctx.sportName);
  return { id: "sports", title: "Autres sports", items };
}

const FREE: LibSection = {
  id: "free",
  title: "Texte libre",
  items: [item("text", "Texte libre", "tel quel", "text")],
};

const ORDER: Partial<Record<Sport, LibSectionId[]>> = {
  strength: ["exercises", "formats", "free", "steps", "stations", "sports"],
  hyrox: ["stations", "steps", "exercises", "formats", "free", "sports"],
  running: ["steps", "exercises", "formats", "free", "stations", "sports"],
};
const OTHER_ORDER: LibSectionId[] = ["steps", "sports", "exercises", "formats", "free", "stations"];

export function librarySections(
  ctx: LibraryContext,
  rawQuery = "",
): { sections: LibSection[]; create: string | null } {
  const query = wordKey(rawQuery);
  const all: Record<LibSectionId, LibSection> = {
    steps: stepsSection(ctx),
    exercises: exercisesSection(ctx, query),
    formats: FORMATS,
    stations: stationsSection(),
    sports: sportsSection(ctx),
    free: FREE,
  };
  const order = ORDER[ctx.sport] ?? OTHER_ORDER;
  if (!query) return { sections: order.map((id) => all[id]), create: null };
  const sections = order
    .map((id) => {
      const section = all[id];
      return id === "exercises"
        ? section
        : { ...section, items: section.items.filter((entry) => entry.search.includes(query)) };
    })
    .filter((section) => section.items.length > 0);
  const exact = sections.some((section) => section.items.some((entry) => entry.search === query));
  const name = rawQuery.trim().replace(/\s+/g, " ");
  return {
    sections,
    create: exact ? null : (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 60),
  };
}

// --- Ce que fait un toucher -----------------------------------------------------------------------
export type LibraryAction =
  { kind: "blocks"; blocks: Block[] } | { kind: "pick"; insert: InsertKind } | { kind: "text" };

const ROUNDS = new Set<string>(["superset", "circuit", "emom", "amrap", "fortime"]);
const STEP_KINDS: Record<string, InsertKind> = {
  "step:warmup": "warmup",
  "step:work": "step",
  "step:recovery": "recovery",
  "step:cooldown": "cooldown",
  "step:repeat": "repeat",
};

export function libraryAction(
  key: string,
  ctx: InsertContext & { inGroup?: GroupFormat | null; exercises?: LibraryExercise[] },
): LibraryAction {
  const inRounds = ROUNDS.has(ctx.inGroup ?? "");
  const stepKind = STEP_KINDS[key];
  if (stepKind) return { kind: "blocks", blocks: makeInsert(stepKind, ctx) };
  if (key === "text") return { kind: "text" };
  if (key.startsWith("format:")) return { kind: "pick", insert: key.slice(7) as InsertKind };
  if (key.startsWith("st:")) {
    return { kind: "blocks", blocks: [stationStep(key.slice(3) as HyroxStation)] };
  }
  if (key.startsWith("sp:other:")) {
    return { kind: "blocks", blocks: [sportStep("other", key.slice(9))] };
  }
  if (key.startsWith("sp:")) return { kind: "blocks", blocks: [sportStep(key.slice(3) as Sport)] };
  if (key.startsWith("exid:")) {
    const rest = key.slice(5);
    const at = rest.indexOf(":");
    const id = rest.slice(0, at);
    const name = rest.slice(at + 1);
    const timed = ctx.exercises?.find((exercise) => exercise.id === id)?.timed ?? false;
    return {
      kind: "blocks",
      blocks: [exerciseBlock({ exerciseId: id, name, timed }, ctx, inRounds)],
    };
  }
  if (key.startsWith("ex:")) {
    const name = key.slice(3).trim();
    return name
      ? { kind: "blocks", blocks: [exerciseBlock({ name }, ctx, inRounds)] }
      : { kind: "blocks", blocks: [] };
  }
  return { kind: "blocks", blocks: [] };
}
