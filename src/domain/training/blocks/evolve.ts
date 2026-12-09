import type { ProgramPlan, Week } from "../program-plan";
import { orderedSessions } from "../scheduling";
import { withEstimatedDuration } from "../session-duration";
import type { SessionDraft } from "../session-v2";
import type { Block, GroupFormat, SessionContentV3 } from "./schema";
import { toBlocksSession } from "./session";
import { formatNumber } from "./text";

// « Faire évoluer à partir d'ici » (maquette v18 : keyOf, evolveValues, evolveSheet, evolveApply) : la
// valeur clé de chaque séance (répétitions, tours, % du max, kilos, durée) monte de semaine en
// semaine, avec un aperçu avant d'appliquer. Une semaine marquée « allégée » redescend. Dans les
// semaines suivantes, la séance de même titre suit ; une séance renommée ou absente n'est pas touchée.

export type EvolveKind = "times" | "pct" | "kg" | "time";
// `path` : les identifiants des blocs depuis la racine ; `value` : en minutes pour une durée.
export type EvolveKey = { kind: EvolveKind; path: string[]; value: number; format?: GroupFormat };

type Plan = Pick<ProgramPlan, "weeks" | "phases">;

export const EVOLVE_STEPS: Record<EvolveKind, { value: number; label: string }[]> = {
  times: [
    { value: 0, label: "Ne change pas" },
    { value: 1, label: "+1 chaque semaine" },
    { value: 0.5, label: "+1 toutes les 2 semaines" },
  ],
  pct: [
    { value: 0, label: "Ne change pas" },
    { value: 2.5, label: "+2,5 % chaque semaine" },
    { value: 5, label: "+5 % chaque semaine" },
  ],
  kg: [
    { value: 0, label: "Ne change pas" },
    { value: 2.5, label: "+2,5 kg chaque semaine" },
    { value: 5, label: "+5 kg chaque semaine" },
  ],
  time: [
    { value: 0, label: "Ne change pas" },
    { value: 5, label: "+5 min chaque semaine" },
    { value: 10, label: "+10 min chaque semaine" },
  ],
};

// Ce que la ligne d'une séance dit sous son titre, dans la fenêtre.
export const evolveWord: Record<EvolveKind, string> = {
  times: "répétitions",
  pct: "% du max",
  kg: "charge",
  time: "durée",
};

const EVOLVING_GROUPS = new Set<GroupFormat>(["repeat", "circuit", "superset"]);

function firstLoaded(items: Block[], path: string[]): EvolveKey | null {
  for (const block of items) {
    if (block.t === "exercise" && (block.loadMode === "pct" || block.loadMode === "kg")) {
      const set = block.sets.find(
        (candidate) =>
          candidate.type === "normal" &&
          (block.loadMode === "pct" ? candidate.pct : candidate.kg) !== undefined,
      );
      const value = block.loadMode === "pct" ? set?.pct : set?.kg;
      if (value !== undefined) return { kind: block.loadMode, path: [...path, block.id], value };
    }
    if (block.t === "group") {
      const inner = firstLoaded(block.items, [...path, block.id]);
      if (inner) return inner;
    }
  }
  return null;
}

// La valeur clé (maquette keyOf) : en musculation, le premier exercice visé en % ou en kg ; sinon la
// première répétition, circuit ou superset ; sinon la première étape de travail en durée.
export function evolveKey(content: SessionContentV3): EvolveKey | null {
  if (content.sport === "strength") {
    const loaded = firstLoaded(content.items, []);
    if (loaded) return loaded;
  }
  const group = content.items.find(
    (block) =>
      block.t === "group" && EVOLVING_GROUPS.has(block.format) && block.times !== undefined,
  );
  if (group?.t === "group" && group.times !== undefined) {
    return { kind: "times", path: [group.id], value: group.times, format: group.format };
  }
  const step = content.items.find(
    (block) => block.t === "step" && block.role === "work" && block.measure.type === "time",
  );
  if (step?.t === "step" && step.measure.type === "time") {
    return { kind: "time", path: [step.id], value: Math.round(step.measure.seconds / 60) };
  }
  return null;
}

export function keyText(kind: EvolveKind, value: number, format?: GroupFormat): string {
  switch (kind) {
    case "times":
      return format === "repeat"
        ? `${value} ×`
        : format === "superset"
          ? `${value} séries`
          : `${value} tours`;
    case "pct":
      return `${formatNumber(value)} %`;
    case "kg":
      return `${formatNumber(value)} kg`;
    case "time":
      return `${value} min`;
  }
}

// Les valeurs semaine par semaine (maquette evolveValues). `from` : la place (0, 1…) de la semaine de
// départ dans `lights` (une case par semaine : allégée ou non). Avant elle : null.
export function evolveValues(
  start: number,
  kind: EvolveKind,
  increment: number,
  lights: boolean[],
  from: number,
  lightOn: boolean,
): (number | null)[] {
  let level = start;
  return lights.map((light, i) => {
    if (i < from) return null;
    if (i === from) return level;
    if (lightOn && light) {
      // × 7 / 10 plutôt que × 0,7 : 45 × 0,7 vaut 31,4999… en virgule flottante.
      if (kind === "times") return Math.max(1, Math.round((level * 7) / 10));
      if (kind === "pct") return level - 10;
      if (kind === "kg") return Math.round((level * 8) / 25) * 2.5;
      return Math.round((level * 7) / 10);
    }
    level += increment;
    return kind === "times" ? Math.floor(level + 1e-9) : level;
  });
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// La nouvelle valeur, dans les bornes du format v3 (répétitions 1 à 50, % au demi, kg à 2,5).
function fitted(kind: EvolveKind, value: number): number {
  if (kind === "times") return clamp(Math.round(value), 1, 50);
  if (kind === "pct") return clamp(Math.round(value * 2) / 2, 1, 150);
  if (kind === "kg") return clamp(Math.round(value / 2.5) * 2.5, 0, 1000);
  return clamp(Math.round(value), 1, 600);
}

function setValue(items: Block[], key: EvolveKey, value: number): Block[] {
  const [head, ...rest] = key.path;
  return items.map((block) => {
    if (block.id !== head) return block;
    if (rest.length > 0) {
      return block.t === "group"
        ? { ...block, items: setValue(block.items, { ...key, path: rest }, value) }
        : block;
    }
    if (key.kind === "times" && block.t === "group") return { ...block, times: value };
    if (key.kind === "time" && block.t === "step") {
      return { ...block, measure: { type: "time", seconds: value * 60 } };
    }
    if ((key.kind === "pct" || key.kind === "kg") && block.t === "exercise") {
      // Chaque série garde son écart avec la première (une pyramide reste une pyramide).
      const delta = value - key.value;
      const field = key.kind;
      return {
        ...block,
        sets: block.sets.map((set) =>
          set.type === "normal" && set[field] !== undefined
            ? { ...set, [field]: fitted(field, (set[field] as number) + delta) }
            : set,
        ),
      };
    }
    return block;
  });
}

const blocksOf = (session: SessionDraft) => toBlocksSession(session).content as SessionContentV3;

// Les séances de la semaine `weekIndex` qui ont une valeur à faire évoluer.
export function evolveRows(
  plan: Plan,
  weekIndex: number,
): { session: SessionDraft; key: EvolveKey }[] {
  const week = plan.weeks.find((candidate) => candidate.index === weekIndex);
  if (!week) return [];
  return orderedSessions(week).flatMap((session) => {
    const content = blocksOf(session);
    const key = content.items.length > 0 ? evolveKey(content) : null;
    return key ? [{ session, key }] : [];
  });
}

// Appliquer (maquette evolveApply) : `increments` donne, par clé de séance de la semaine de départ, le
// pas choisi. `changed` : le nombre de séances modifiées dans les semaines suivantes.
// Une séance suit sa « jumelle » : la n-ième séance de même titre de chaque semaine suivante, dans
// l'ordre de la semaine (relecture de la tranche 4 : « Dupliquer la séance » donne des titres en
// double). `locked` : une semaine passée n'est jamais réécrite (BR-07) ; `skipped` les compte.
// `previous` : les séances d'avant, pour « Annuler ». La durée suit la nouvelle valeur (sauf si le
// coach l'a corrigée).
export function applyEvolution<T extends Plan>(
  plan: T,
  weekIndex: number,
  increments: Record<string, number>,
  lightOn: boolean,
  locked: (index: number) => boolean = () => false,
): { plan: T; changed: number; skipped: number; previous: SessionDraft[] } {
  const from = plan.weeks.findIndex((week) => week.index === weekIndex);
  const start = plan.weeks[from];
  if (from < 0 || !start) return { plan, changed: 0, skipped: 0, previous: [] };
  const lights = plan.weeks.map((week) => week.light);
  const rank = (sessions: SessionDraft[], session: SessionDraft) =>
    sessions.filter((other) => other.title === session.title).indexOf(session);
  const startOrder = orderedSessions(start);
  const previous: SessionDraft[] = [];
  const skippedWeeks = new Set<number>();
  let weeks: Week[] = plan.weeks;
  for (const row of evolveRows(plan, weekIndex)) {
    const increment = increments[row.session.key] ?? EVOLVE_STEPS[row.key.kind][1]!.value;
    if (increment === 0) continue;
    const values = evolveValues(row.key.value, row.key.kind, increment, lights, from, lightOn);
    const nth = rank(startOrder, row.session);
    weeks = weeks.map((week, i) => {
      if (i <= from) return week;
      const twin = orderedSessions(week).filter((session) => session.title === row.session.title)[
        nth
      ];
      const at = twin ? week.sessions.indexOf(twin) : -1;
      const target = week.sessions[at];
      const value = values[i];
      if (!target || value === null || value === undefined) return week;
      const content = blocksOf(target);
      const key = evolveKey(content);
      if (!key || key.kind !== row.key.kind) return week;
      const next = fitted(key.kind, value);
      if (next === key.value) return week;
      if (locked(week.index)) {
        skippedWeeks.add(week.index);
        return week;
      }
      previous.push(target);
      const sessions = [...week.sessions];
      sessions[at] = withEstimatedDuration({
        ...toBlocksSession(target),
        content: { ...content, items: setValue(content.items, key, next) },
      });
      return { ...week, sessions };
    });
  }
  const skipped = skippedWeeks.size;
  return previous.length
    ? { plan: { ...plan, weeks }, changed: previous.length, skipped, previous }
    : { plan, changed: 0, skipped, previous: [] };
}
