import { contentFromV2 } from "./blocks/from-v2";
import { sportLabels, type Sport } from "./blocks/schema";
import type { ProgramDiscipline } from "./discipline";
import { localId } from "./local-id";
import {
  weekName,
  type AimDefaults,
  type Phase,
  type ProgramPlan,
  type Week,
} from "./program-plan";
import {
  copyPlacement,
  dayHasRoom,
  detachCoach,
  fillMoments,
  sessionDay,
  setWeekFixed,
  setWeekOrdered,
  suggestedMoment,
} from "./scheduling";
import {
  MAX_SESSIONS_PER_WEEK,
  WEEKDAYS,
  type SessionBody,
  type SessionContent,
  type SessionDraft,
  type Weekday,
} from "./session-v2";

export { localId };

// Opérations de l'éditeur de programme (03, D-157) sur le plan (semaines, phases, séances) : règles
// PURES, testées par Vitest. Chacune renvoie un nouveau plan, sans modifier l'ancien (l'éditeur garde
// l'historique simple : enregistrement automatique du nouveau plan).

type Plan = Pick<ProgramPlan, "weeks" | "phases">;

export function sessionKeys(plan: Plan): Set<string> {
  return new Set(plan.weeks.flatMap((week) => week.sessions.map((session) => session.key)));
}

const updateWeek = <T extends Plan>(plan: T, index: number, change: (week: Week) => Week): T => ({
  ...plan,
  weeks: plan.weeks.map((week) => (week.index === index ? change(week) : week)),
});

// ---------------------------------------------------------------------------
// Semaines
// ---------------------------------------------------------------------------
export function addWeek<T extends Plan>(plan: T): T {
  const last = plan.weeks[plan.weeks.length - 1];
  return {
    ...plan,
    weeks: [
      ...plan.weeks,
      {
        index: plan.weeks.length + 1,
        light: false,
        scheduling: last?.scheduling ?? "ordered",
        sessions: [],
      },
    ],
  };
}

// Retirer une semaine : les suivantes remontent d'un cran, les phases suivent (une phase vidée disparaît).
export function removeWeek<T extends Plan>(plan: T, index: number): T {
  if (plan.weeks.length <= 1) return plan;
  const weeks = plan.weeks
    .filter((week) => week.index !== index)
    .map((week, i) => ({ ...week, index: i + 1 }));
  const phases = plan.phases
    .map((phase) => ({
      ...phase,
      weekFrom: phase.weekFrom > index ? phase.weekFrom - 1 : phase.weekFrom,
      weekTo: phase.weekTo >= index ? phase.weekTo - 1 : phase.weekTo,
    }))
    .filter((phase) => phase.weekTo >= phase.weekFrom);
  return { ...plan, weeks, phases };
}

export function setWeekLight<T extends Plan>(plan: T, index: number, light: boolean): T {
  return updateWeek(plan, index, (week) => ({ ...week, light }));
}

// Copie d'une séance, avec une nouvelle clé (une séance n'existe qu'une fois dans le programme).
function copySession(session: SessionDraft, taken: Set<string>): SessionDraft {
  const key = localId("s", taken);
  taken.add(key);
  return { ...session, key };
}

// « Dupliquer vers… » : les séances de la semaine source REMPLACENT celles des semaines choisies.
// Les rendez-vous du coach ne se copient pas (revue MVP du 13/11, C5) : ils sont datés dans la semaine
// source ; la copie garde leur jour en jours fixes (detachCoach).
export function duplicateWeekTo<T extends Plan>(plan: T, source: number, targets: number[]): T {
  const from = plan.weeks.find((week) => week.index === source);
  if (!from) return plan;
  const taken = sessionKeys(plan);
  return {
    ...plan,
    weeks: plan.weeks.map((week) =>
      targets.includes(week.index) && week.index !== source
        ? {
            ...week,
            scheduling: from.scheduling,
            sessions: from.sessions.map((session) =>
              copySession(detachCoach(session, from.scheduling), taken),
            ),
          }
        : week,
    ),
  };
}

// ---------------------------------------------------------------------------
// Agenda des semaines (tranche 4, maquette v18)
// ---------------------------------------------------------------------------
export const MAX_WEEKS = 52;

// Une semaine copiée dans une autre position : nouvelles clés, sans rendez-vous du coach, sans nom ni
// « allégée » (la copie est une semaine ordinaire, comme dans la maquette).
function copyWeek(week: Week, index: number, taken: Set<string>): Week {
  return {
    index,
    light: false,
    scheduling: week.scheduling,
    sessions: week.sessions.map((session) =>
      copySession(detachCoach(session, week.scheduling), taken),
    ),
  };
}

// « Dupliquer la semaine » : la copie arrive juste après, les suivantes reculent d'un cran, les phases
// suivent (la phase de la semaine copiée s'allonge d'une semaine). 52 semaines : rien n'est ajouté
// (« max »). `locked` (relecture de la tranche 4) : si la semaine d'après est passée, la copie
// prendrait sa place et ferait reculer des semaines déjà vécues : refusé (« past »).
export function duplicateWeekAfter<T extends Plan>(
  plan: T,
  index: number,
  locked: (index: number) => boolean = () => false,
): { plan: T; index: number | null; reason?: "max" | "past" } {
  const source = plan.weeks.find((week) => week.index === index);
  if (!source) return { plan, index: null };
  if (plan.weeks.length >= MAX_WEEKS) return { plan, index: null, reason: "max" };
  if (locked(index + 1)) return { plan, index: null, reason: "past" };
  const copy = copyWeek(source, index + 1, sessionKeys(plan));
  const weeks = plan.weeks.flatMap((week) =>
    week.index === index
      ? [week, copy]
      : [week.index > index ? { ...week, index: week.index + 1 } : week],
  );
  const phases = plan.phases.map((phase) => ({
    ...phase,
    weekFrom: phase.weekFrom > index ? phase.weekFrom + 1 : phase.weekFrom,
    weekTo: phase.weekTo >= index ? phase.weekTo + 1 : phase.weekTo,
  }));
  return { plan: { ...plan, weeks, phases }, index: index + 1 };
}

// « + Semaine » (maquette `addweek`) : la nouvelle semaine reprend les séances de la dernière.
export function addWeekCopy<T extends Plan>(plan: T): T {
  const last = plan.weeks[plan.weeks.length - 1];
  if (!last || plan.weeks.length >= MAX_WEEKS) return plan;
  return { ...plan, weeks: [...plan.weeks, copyWeek(last, last.index + 1, sessionKeys(plan))] };
}

// « Renommer la semaine » : un nom vide rend celui de sa phase.
export function renameWeek<T extends Plan>(plan: T, index: number, name: string | null): T {
  const clean = name?.trim().replace(/\s+/g, " ").slice(0, 40) ?? "";
  return updateWeek(plan, index, (week) => {
    const next: Week = { ...week };
    delete next.name;
    if (clean) next.name = clean;
    return next;
  });
}

// En-tête d'une semaine : « Semaine 3 · Développement » (son nom, sinon celui de sa phase).
export function weekTitle(plan: Plan, week: Week): string {
  const name = weekName(plan, week.index);
  return name ? `Semaine ${week.index} · ${name}` : `Semaine ${week.index}`;
}

// « Copier dans les semaines suivantes » : une copie dans chaque semaine qui suit. Jours fixes : le
// même jour, si ce jour et la semaine ont de la place ; dans l'ordre : à la fin. Une semaine sans place
// est sautée ; `copied` dit combien de copies ont été faites. Une semaine passée (`locked`, BR-07)
// ne reçoit jamais de copie ; `skipped` les compte.
export function copyToFollowingWeeks<T extends Plan>(
  plan: T,
  weekIndex: number,
  key: string,
  locked: (index: number) => boolean = () => false,
): { plan: T; copied: number; skipped: number } {
  const found = findSession(plan, key);
  if (!found || found.week.index !== weekIndex) return { plan, copied: 0, skipped: 0 };
  const day = found.week.scheduling === "fixed" ? sessionDay(found.session) : null;
  const taken = sessionKeys(plan);
  let copied = 0;
  let skipped = 0;
  const weeks = plan.weeks.map((week) => {
    if (week.index <= weekIndex) return week;
    if (locked(week.index)) {
      skipped += 1;
      return week;
    }
    if (week.sessions.length >= MAX_SESSIONS_PER_WEEK) return week;
    const base = detachCoach(found.session, week.scheduling);
    if (week.scheduling === "fixed" && day) {
      if (!dayHasRoom(week, day)) return week;
      const copy = copySession(
        {
          ...base,
          fixedDay: day,
          fixedTime: undefined,
          moment: suggestedMoment(week, day) ?? undefined,
        },
        taken,
      );
      copied += 1;
      return fillMoments({ ...week, sessions: [...week.sessions, copy] });
    }
    const copy = copySession(
      { ...base, fixedDay: undefined, fixedTime: undefined, moment: undefined },
      taken,
    );
    copied += 1;
    return { ...week, sessions: [...week.sessions, copy] };
  });
  return copied ? { plan: { ...plan, weeks }, copied, skipped } : { plan, copied: 0, skipped };
}

// Une semaine pleine (14 séances, D-164) n'en reçoit plus : le brouillon serait refusé.
export function weekIsFull(plan: Plan, weekIndex: number): boolean {
  const week = plan.weeks.find((item) => item.index === weekIndex);
  return (week?.sessions.length ?? 0) >= MAX_SESSIONS_PER_WEEK;
}

// ---------------------------------------------------------------------------
// Séances
// ---------------------------------------------------------------------------
// Ajouter une séance à une semaine ; key = null si la semaine est pleine (rien n'est ajouté).
// `extra` : ce que la séance garde en plus de son contenu (modèle d'origine, C23).
export function addSession<T extends Plan>(
  plan: T,
  weekIndex: number,
  body: SessionBody,
  extra: Pick<SessionDraft, "sourceTemplate"> = {},
): {
  plan: T;
  key: string | null;
} {
  if (weekIsFull(plan, weekIndex)) return { plan, key: null };
  const key = localId("s", sessionKeys(plan));
  const session: SessionDraft = {
    ...body,
    key,
    athleteCanMove: false,
    ...(extra.sourceTemplate ? { sourceTemplate: extra.sourceTemplate } : {}),
  };
  return {
    plan: updateWeek(plan, weekIndex, (week) => ({
      ...week,
      sessions: [...week.sessions, session],
    })),
    key,
  };
}

// « + Séance » de l'agenda (maquette addorder, addday) : une séance vide, du sport du programme ; le
// coach l'écrit ensuite (la case dit « Séance vide · Touche pour écrire »).
export function emptySession(sport: Sport): SessionBody {
  return {
    title: BLANK_SESSION_TITLE,
    sessionType: sportLabels[sport],
    durationMinutes: 5,
    content: { format: "blocks", sport, items: [] },
  };
}

// Le sport des séances vides d'un programme (« + Séance », Départ) : un programme hybride ou parti
// d'une page blanche (« other ») commence en course ; le coach change le sport dans la séance.
export const programSport = (discipline: ProgramDiscipline): Sport =>
  discipline === "hybrid" || discipline === "other" ? "running" : discipline;

// ---------------------------------------------------------------------------
// Départ (tranche 5, maquette v18) : les semaines d'un nouveau programme ou modèle de programme.
// Page blanche : chaque semaine reçoit N séances vides. Depuis un modèle (ou un ancien programme) :
// ses semaines, ramenées au nombre choisi (les semaines ajoutées reçoivent N séances vides) ; dans
// chaque semaine, toutes ses séances (ses N premières si N est sous le rythme de la source),
// complétées par des séances vides si N dépasse son rythme. Puis l'organisation choisie : dans l'ordre (aucun jour), ou
// jours fixes (une séance qui a déjà son jour le garde ; les autres prennent les jours libres, du
// lundi vers le dimanche). Un rendez-vous du coach ne se copie jamais (detachCoach).
// ---------------------------------------------------------------------------
export type StartShape = {
  scheduling: Week["scheduling"];
  sessionsPerWeek: number;
  weeksCount: number;
  sport: Sport;
};

function startDays(sessions: SessionDraft[]): Map<string, Weekday> {
  const days = new Map<string, Weekday>();
  const used = new Set<Weekday>();
  for (const session of sessions) {
    if (!session.fixedDay) continue;
    days.set(session.key, session.fixedDay);
    used.add(session.fixedDay);
  }
  for (const session of sessions) {
    if (session.fixedDay) continue;
    const free = WEEKDAYS.find((day) => !used.has(day));
    if (!free) continue;
    days.set(session.key, free);
    used.add(free);
  }
  return days;
}

// `source.sessionsPerWeek` : le rythme de la source. Une semaine de la source n'est complétée que des
// séances demandées EN PLUS de ce rythme : au même rythme, une semaine plus courte (semaine de course,
// semaine allégée) reste telle quelle, sans cases vides à supprimer.
export function startWeeks(
  input: StartShape,
  source: (Plan & { sessionsPerWeek?: number }) | null,
): Plan {
  const taken = new Set(source ? sessionKeys(source) : []);
  const extra = Math.max(0, input.sessionsPerWeek - (source?.sessionsPerWeek ?? 0));
  // On ne retire des séances que si le coach a baissé le rythme sous celui de la source : au même
  // rythme, une semaine que le coach avait enrichie garde tout (relecture de la tranche 5, I1).
  const keep =
    input.sessionsPerWeek < (source?.sessionsPerWeek ?? 0)
      ? input.sessionsPerWeek
      : MAX_SESSIONS_PER_WEEK;
  const weeks = Array.from({ length: input.weeksCount }, (_, i): Week => {
    const from = source?.weeks[i];
    const sessions = (from?.sessions ?? [])
      .slice(0, keep)
      .map((session) => detachCoach(session, input.scheduling));
    const wanted = from
      ? Math.min(input.sessionsPerWeek, from.sessions.length + extra)
      : input.sessionsPerWeek;
    while (sessions.length < wanted) {
      const key = localId("s", taken);
      taken.add(key);
      sessions.push({ ...emptySession(input.sport), key, athleteCanMove: false });
    }
    const week: Week = {
      index: i + 1,
      ...(from?.name ? { name: from.name } : {}),
      light: from?.light ?? false,
      scheduling: input.scheduling,
      sessions,
    };
    return input.scheduling === "ordered"
      ? setWeekOrdered(week)
      : setWeekFixed(week, startDays(sessions));
  });
  const phases = (source?.phases ?? [])
    .filter((phase) => phase.weekFrom <= input.weeksCount)
    .map((phase) => ({ ...phase, weekTo: Math.min(phase.weekTo, input.weeksCount) }));
  return { weeks, phases };
}

// Ajouter une séance à une semaine, sur un jour en jours fixes (avec un moment si le jour en a déjà
// une ; 4 par jour au plus), à la fin sinon. key = null si la semaine ou le jour est plein.
export function addSessionOnDay<T extends Plan>(
  plan: T,
  weekIndex: number,
  body: SessionBody,
  day: Weekday | null,
): { plan: T; key: string | null } {
  const week = plan.weeks.find((item) => item.index === weekIndex);
  if (!week || weekIsFull(plan, weekIndex)) return { plan, key: null };
  const onDay = week.scheduling === "fixed" && day !== null;
  if (onDay && !dayHasRoom(week, day)) return { plan, key: null };
  const key = localId("s", sessionKeys(plan));
  const moment = onDay ? suggestedMoment(week, day) : null;
  const session: SessionDraft = {
    ...body,
    key,
    athleteCanMove: false,
    ...(onDay ? { fixedDay: day } : {}),
    ...(moment ? { moment } : {}),
  };
  return {
    plan: updateWeek(plan, weekIndex, (current) =>
      fillMoments({ ...current, sessions: [...current.sessions, session] }),
    ),
    key,
  };
}

// « Annuler » après la croix : la séance revient à sa place, avec son contenu (« restored »). Déjà là
// (Annuler deux fois) : rien ne change (« present »). La place a été prise entre-temps (relecture de
// la tranche 4) : semaine pleine (14) → rien ne revient (« full ») ; jour plein (4, jours fixes) → la
// séance revient sans jour (« dayless »). Le brouillon reste toujours valide.
export type RestoreOutcome = "restored" | "present" | "full" | "dayless";

export function restoreSession<T extends Plan>(
  plan: T,
  weekIndex: number,
  session: SessionDraft,
  position: number,
): { plan: T; outcome: RestoreOutcome } {
  if (findSession(plan, session.key)) return { plan, outcome: "present" };
  if (weekIsFull(plan, weekIndex)) return { plan, outcome: "full" };
  const week = plan.weeks.find((item) => item.index === weekIndex);
  if (!week) return { plan, outcome: "full" };
  const day = week.scheduling === "fixed" ? sessionDay(session) : null;
  const dayless = day !== null && !dayHasRoom(week, day);
  const back: SessionDraft = dayless
    ? { ...session, fixedDay: undefined, fixedTime: undefined, moment: undefined }
    : session;
  return {
    plan: updateWeek(plan, weekIndex, (current) => {
      const sessions = [...current.sessions];
      sessions.splice(Math.min(Math.max(position, 0), sessions.length), 0, back);
      return { ...current, sessions };
    }),
    outcome: dayless ? "dayless" : "restored",
  };
}

export function moveSession<T extends Plan>(
  plan: T,
  weekIndex: number,
  key: string,
  direction: -1 | 1,
): T {
  return updateWeek(plan, weekIndex, (week) => {
    const from = week.sessions.findIndex((session) => session.key === key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= week.sessions.length) return week;
    const sessions = [...week.sessions];
    const [moved] = sessions.splice(from, 1);
    if (moved) sessions.splice(to, 0, moved);
    return { ...week, sessions };
  });
}

// Glisser une séance (EDT-F06) : de la place `from` à la place `to` de sa semaine.
export function moveSessionTo<T extends Plan>(
  plan: T,
  weekIndex: number,
  from: number,
  to: number,
): T {
  const week = plan.weeks.find((item) => item.index === weekIndex);
  if (!week || from === to || from < 0 || to < 0) return plan;
  if (from >= week.sessions.length || to >= week.sessions.length) return plan;
  return updateWeek(plan, weekIndex, (current) => {
    const sessions = [...current.sessions];
    const [moved] = sessions.splice(from, 1);
    if (moved) sessions.splice(to, 0, moved);
    return { ...current, sessions };
  });
}

// Dupliquer une séance : la copie arrive juste après l'originale, dans la même semaine, sans le
// rendez-vous du coach. En jours fixes, elle prend le même jour avec le premier moment libre ; si ce
// jour a déjà 4 séances, elle reste sans jour (C12). Semaine pleine (14) : rien n'est copié.
export function duplicateSession<T extends Plan>(
  plan: T,
  weekIndex: number,
  key: string,
): { plan: T; key: string | null } {
  if (weekIsFull(plan, weekIndex)) return { plan, key: null };
  const taken = sessionKeys(plan);
  let created: string | null = null;
  const next = updateWeek(plan, weekIndex, (week) => {
    const at = week.sessions.findIndex((session) => session.key === key);
    const original = week.sessions[at];
    if (!original) return week;
    const copy = copySession(
      { ...original, withCoach: undefined, ...copyPlacement(week, original) },
      taken,
    );
    created = copy.key;
    const sessions = [...week.sessions];
    sessions.splice(at + 1, 0, copy);
    return fillMoments({ ...week, sessions });
  });
  return { plan: next, key: created };
}

export function removeSession<T extends Plan>(plan: T, weekIndex: number, key: string): T {
  return updateWeek(plan, weekIndex, (week) => ({
    ...week,
    sessions: week.sessions.filter((session) => session.key !== key),
  }));
}

export function replaceSession<T extends Plan>(plan: T, session: SessionDraft): T {
  return {
    ...plan,
    weeks: plan.weeks.map((week) => ({
      ...week,
      sessions: week.sessions.map((current) => (current.key === session.key ? session : current)),
    })),
  };
}

export function findSession(
  plan: Plan,
  key: string,
): { week: Week; session: SessionDraft; position: number } | null {
  for (const week of plan.weeks) {
    const position = week.sessions.findIndex((session) => session.key === key);
    const session = week.sessions[position];
    if (session) return { week, session, position };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Phases (contiguës, une semaine dans une seule phase : BR-17)
// ---------------------------------------------------------------------------
// Nouvelle phase sur les semaines qui suivent la dernière phase (jusqu'à la fin du programme).
export function addPhase<T extends Plan>(plan: T, name: string): T {
  const last = [...plan.phases].sort((a, b) => a.weekTo - b.weekTo)[plan.phases.length - 1];
  const from = last ? last.weekTo + 1 : 1;
  if (from > plan.weeks.length) return plan;
  const phase: Phase = {
    id: localId("p", new Set(plan.phases.map((item) => item.id))),
    name,
    weekFrom: from,
    weekTo: plan.weeks.length,
  };
  return { ...plan, phases: [...plan.phases, phase] };
}

export function renamePhase<T extends Plan>(plan: T, id: string, name: string): T {
  return {
    ...plan,
    phases: plan.phases.map((phase) => (phase.id === id ? { ...phase, name } : phase)),
  };
}

// Semaines d'une phase (« Modifier les semaines ») : une phase voisine collée suit la limite déplacée
// (les phases restent contiguës) et garde au moins une semaine ; sans voisine, jusqu'au bout du
// programme. Renvoie les bornes permises pour le début et la fin.
function neighbours(plan: Plan, id: string) {
  const sorted = [...plan.phases].sort((a, b) => a.weekFrom - b.weekFrom);
  const at = sorted.findIndex((phase) => phase.id === id);
  return { phase: sorted[at], previous: at > 0 ? sorted[at - 1] : undefined, next: sorted[at + 1] };
}

export function phaseRangeBounds(plan: Plan, id: string): { minFrom: number; maxTo: number } {
  const { previous, next } = neighbours(plan, id);
  return {
    minFrom: previous ? previous.weekFrom + 1 : 1,
    maxTo: next ? next.weekTo - 1 : plan.weeks.length,
  };
}

export function setPhaseRange<T extends Plan>(plan: T, id: string, from: number, to: number): T {
  const { phase, previous, next } = neighbours(plan, id);
  if (!phase) return plan;
  const { minFrom, maxTo } = phaseRangeBounds(plan, id);
  const weekFrom = Math.min(Math.max(from, minFrom), maxTo);
  const weekTo = Math.min(Math.max(to, weekFrom), maxTo);
  // Une voisine collée (ou qui déborderait) suit la nouvelle limite.
  const previousTo =
    previous && (previous.weekTo === phase.weekFrom - 1 || previous.weekTo >= weekFrom)
      ? weekFrom - 1
      : undefined;
  const nextFrom =
    next && (next.weekFrom === phase.weekTo + 1 || next.weekFrom <= weekTo)
      ? weekTo + 1
      : undefined;
  return {
    ...plan,
    phases: plan.phases.map((item) => {
      if (item.id === id) return { ...item, weekFrom, weekTo };
      if (item.id === previous?.id && previousTo !== undefined)
        return { ...item, weekTo: previousTo };
      if (item.id === next?.id && nextFrom !== undefined) return { ...item, weekFrom: nextFrom };
      return item;
    }),
  };
}

// Retirer une phase : ses semaines restent, sans phase ; les phases restent contiguës, donc seule la
// première ou la dernière peut partir sans trou, sinon la précédente reprend ses semaines.
export function removePhase<T extends Plan>(plan: T, id: string): T {
  const sorted = [...plan.phases].sort((a, b) => a.weekFrom - b.weekFrom);
  const at = sorted.findIndex((phase) => phase.id === id);
  if (at < 0) return plan;
  const removed = sorted[at] as Phase;
  const rest = sorted.filter((phase) => phase.id !== id);
  const isEdge = at === 0 || at === sorted.length - 1;
  return {
    ...plan,
    phases: isEdge
      ? rest
      : rest.map((phase) =>
          phase.weekTo === removed.weekFrom - 1 ? { ...phase, weekTo: removed.weekTo } : phase,
        ),
  };
}

// Ce qu'une séance vide porte tant que le coach ne l'a pas complétée (avertissement de publication,
// revue MVP du 13/11, C24).
export const BLANK_SESSION_TITLE = "Nouvelle séance";
export const BLANK_EXERCISE_NAME = "Exercice à choisir";

// Séance vide d'une discipline (« Ajouter une séance ») : valide pour le schéma, à compléter dans
// l'éditeur de séance (04 à 06). Elle suit la façon de viser par défaut du programme (BR-12) :
// Running en zones de FC (Z2, les bpm se calculent depuis la FC max), Musculation en % du max (70 %).
// Tranche 2 : la séance vide est en blocs (même titre, même durée, mêmes valeurs qu'avant).
export function blankSession(
  discipline: "running" | "strength" | "hyrox",
  aims: AimDefaults = { running: "pace", strength: "kg" },
): SessionBody {
  const session = blankSessionV2(discipline, aims);
  return { ...session, content: contentFromV2(session.content) };
}

function blankSessionV2(
  discipline: "running" | "strength" | "hyrox",
  aims: AimDefaults,
): SessionBody & { content: SessionContent } {
  switch (discipline) {
    case "running":
      return {
        title: BLANK_SESSION_TITLE,
        sessionType: "Endurance",
        durationMinutes: 45,
        content: {
          discipline: "running",
          items: [
            {
              id: "e1",
              kind: "step",
              role: "run",
              measure: { type: "time", seconds: 2700 },
              ...(aims.running === "hr" ? { target: { kind: "hr" as const, zone: 2 } } : {}),
            },
          ],
        },
      };
    case "strength":
      return {
        title: BLANK_SESSION_TITLE,
        sessionType: "Force",
        durationMinutes: 60,
        content: {
          discipline: "strength",
          items: [
            {
              id: "x1",
              kind: "exercise",
              name: BLANK_EXERCISE_NAME,
              loadMode: aims.strength,
              sets: [
                { type: "normal", repsMin: 10, ...(aims.strength === "pct" ? { pct: 70 } : {}) },
              ],
            },
          ],
        },
      };
    case "hyrox":
      return {
        title: BLANK_SESSION_TITLE,
        sessionType: "Circuit",
        durationMinutes: 60,
        content: {
          discipline: "hyrox",
          items: [
            {
              id: "b1",
              kind: "block",
              format: "simple",
              title: "Échauffement",
              loads: "coach",
              lines: [{ id: "l1", kind: "run", meters: 1000 }],
            },
          ],
        },
      };
  }
}
