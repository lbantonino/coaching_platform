import { sessionDiscipline } from "./blocks/session";
import { hrZoneRange, paceRangeFromVma } from "./aims";
import type { Block, Target } from "./blocks/schema";
import { PACE_MAX_SEC_PER_KM, PACE_MIN_SEC_PER_KM } from "./pace";
import type { Discipline } from "./discipline";
import { parseProgramSession, upgradeV1Session } from "./program-session";
import {
  programDraftSchema,
  type AimDefaults,
  type Phase,
  type ProgramDraft,
  type ProgramPlan,
  type Week,
} from "./program-plan";
import { detachCoach, plannedDate, weekdayOf, weekMonday } from "./scheduling";
import {
  MAX_SESSIONS_PER_WEEK,
  publishedSessionSchema,
  publishedSessionV3Schema,
  type AnySessionContent,
  type SessionDraft,
} from "./session-v2";

// Passer d'une version publiée à un brouillon, et d'un modèle au programme d'un sportif. Règles PURES.

// Façons de viser des programmes d'avant l'éditeur (livraison, « données existantes ») : allure, kg.
export const LEGACY_AIM_DEFAULTS: AimDefaults = { running: "pace", strength: "kg" };

// Séance encadrée du coach (agenda), pour dater une séance « avec le coach » d'une semaine donnée.
export type CoachSessionSlot = { id: string; startsOn: string; startTime: string };

// Le VRAI rendez-vous d'une séance encadrée dans une semaine (lundi à dimanche), lu dans l'agenda
// (dates calculées, dates déplacées) ; null s'il n'y en a pas cette semaine-là.
export type MeetingResolver = (
  coachSessionId: string,
  monday: string,
  sunday: string,
) => { date: string; time: string } | null;

export type PublicationSource = {
  program: {
    title: string;
    goal: string | null;
    discipline: Discipline | null;
    startDate: string;
    weeksCount: number;
  };
  snapshot: unknown;
  sessions: { key: string; weekIndex: number; slotIndex: number; json: unknown }[];
  coachSessions: readonly CoachSessionSlot[];
  // Revue MVP du 13/11 (B5) : sans lui, une séance v1 « avec le coach » était datée au jour de la
  // semaine de la PREMIÈRE date de la séance encadrée, même si elle n'avait pas lieu cette semaine-là
  // (séance ponctuelle, série terminée, date déplacée) : un rendez-vous inventé. Le serveur passe
  // l'agenda réel ; sans résolveur (tests), on suppose une séance hebdomadaire.
  meetingIn?: MeetingResolver;
};

const addDaysIso = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// Semaines consécutives de même étiquette (v1 : « Préparation », « Allègement »…) -> phases.
function phasesFromLabels(labels: (string | null)[]): Phase[] {
  const phases: Phase[] = [];
  labels.forEach((label, i) => {
    const index = i + 1;
    const last = phases[phases.length - 1];
    if (!label) return;
    if (last && last.name === label && last.weekTo === index - 1) last.weekTo = index;
    else
      phases.push({
        id: `p${phases.length + 1}`,
        name: label.slice(0, 40),
        weekFrom: index,
        weekTo: index,
      });
  });
  // Contiguës (BR-17) : une semaine sans étiquette entre deux phases rejoint la précédente.
  for (let i = 1; i < phases.length; i++) {
    const previous = phases[i - 1] as Phase;
    const phase = phases[i] as Phase;
    if (phase.weekFrom > previous.weekTo + 1) previous.weekTo = phase.weekFrom - 1;
  }
  return phases;
}

function snapshotWeeks(
  snapshot: unknown,
): { index: number; label: string | null; light?: boolean; scheduling?: string }[] {
  if (typeof snapshot !== "object" || snapshot === null || !("weeks" in snapshot)) return [];
  const weeks = (snapshot as { weeks: unknown }).weeks;
  if (!Array.isArray(weeks)) return [];
  return weeks.flatMap((week) =>
    typeof week === "object" &&
    week !== null &&
    typeof (week as { index?: unknown }).index === "number"
      ? [
          {
            index: (week as { index: number }).index,
            label:
              typeof (week as { label?: unknown }).label === "string"
                ? (week as { label: string }).label
                : null,
            light: (week as { light?: unknown }).light === true,
            scheduling:
              (week as { scheduling?: unknown }).scheduling === "fixed" ? "fixed" : "ordered",
          },
        ]
      : [],
  );
}

function snapshotPhases(snapshot: unknown): Phase[] | null {
  if (typeof snapshot !== "object" || snapshot === null || !("schemaVersion" in snapshot))
    return null;
  const phases = (snapshot as { phases?: unknown }).phases;
  return Array.isArray(phases) ? (phases as Phase[]) : null;
}

// Brouillon d'un programme publié qui n'en a pas encore (publié avant l'éditeur, ou dont le brouillon
// n'a jamais été ouvert) : la version active, reprise sans perte. null si elle ne forme pas un
// brouillon valide (le coach en est averti au lieu de perdre des séances en silence).
export function draftFromPublication(source: PublicationSource): ProgramDraft | null {
  const { program } = source;
  const weeksMeta = snapshotWeeks(source.snapshot);
  const weeks: Week[] = Array.from({ length: program.weeksCount }, (_, i) => {
    const meta = weeksMeta.find((week) => week.index === i + 1);
    return {
      index: i + 1,
      light: meta?.light ?? false,
      scheduling: meta?.scheduling === "fixed" ? "fixed" : "ordered",
      sessions: [],
    };
  });

  const disciplines = new Map<Discipline, number>();
  const rows = [...source.sessions].sort(
    (a, b) => a.weekIndex - b.weekIndex || a.slotIndex - b.slotIndex,
  );
  for (const row of rows) {
    const week = weeks[row.weekIndex - 1];
    if (!week) return null;
    let session: SessionDraft | null = null;
    const stored = (row.json as { schemaVersion?: unknown } | null)?.schemaVersion;
    const published =
      stored === 3
        ? publishedSessionV3Schema.safeParse(row.json)
        : publishedSessionSchema.safeParse(row.json);
    if (published.success) {
      // La version figée devient une séance du brouillon : même contenu (en blocs pour une v3, valeurs
      // du sportif comprises). Le numéro de schéma, inconnu du brouillon, est retiré par
      // programDraftSchema plus bas.
      session = { ...published.data, key: row.key } as SessionDraft;
    } else if (stored !== undefined) {
      return null;
    } else {
      const v1 = parseProgramSession(row.json);
      if (!v1) return null;
      let withCoach: SessionDraft["withCoach"];
      const coach = v1.withCoach
        ? source.coachSessions.find((candidate) => candidate.id === v1.withCoach?.sessionId)
        : undefined;
      if (coach) {
        const monday = weekMonday(program.startDate, row.weekIndex);
        const meeting = source.meetingIn
          ? source.meetingIn(coach.id, monday, addDaysIso(monday, 6))
          : {
              date: plannedDate(program.startDate, row.weekIndex, weekdayOf(coach.startsOn)),
              time: coach.startTime,
            };
        // Pas de rendez-vous cette semaine-là : la séance reste, sans date (jamais inventée).
        if (meeting) {
          withCoach = {
            coachSessionId: coach.id,
            date: meeting.date,
            time: meeting.time.slice(0, 5),
          };
        }
      }
      session = upgradeV1Session(v1, row.key, withCoach);
    }
    disciplines.set(
      sessionDiscipline(session.content),
      (disciplines.get(sessionDiscipline(session.content)) ?? 0) + 1,
    );
    week.sessions.push(session);
  }

  const majority = [...disciplines.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const draft = {
    schemaVersion: 2 as const,
    title: program.title,
    discipline: program.discipline ?? majority ?? "hybrid",
    aimDefaults: LEGACY_AIM_DEFAULTS,
    sessionsPerWeek: Math.min(
      Math.max(...weeks.map((week) => week.sessions.length), 1),
      MAX_SESSIONS_PER_WEEK,
    ),
    phases:
      snapshotPhases(source.snapshot) ??
      phasesFromLabels(
        weeks.map((week) => weeksMeta.find((meta) => meta.index === week.index)?.label ?? null),
      ),
    weeks,
    startDate: program.startDate,
    ...(program.goal ? { goal: { note: program.goal.slice(0, 300) } } : {}),
  };
  const parsed = programDraftSchema.safeParse(draft);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// Adapter un plan (modèle, ancien programme) à un sportif : nombre de semaines, et valeurs calculées
// depuis SES repères (allure depuis la VMA, plage de FC depuis la FC max). Sans repère : on garde ce
// qui est écrit. Les rendez-vous du coach ne se copient pas (ils appartiennent à l'agenda d'origine).
// ---------------------------------------------------------------------------
export type AthleteAims = { vmaKmh: number | null; hrMax: number | null; ftpWatts?: number | null };

// Séance en blocs : seules les valeurs CALCULÉES déjà enregistrées (allure d'un % VMA, plage de FC
// d'une zone, watts d'un % FTP) sont refaites depuis les repères du nouveau sportif, à toute
// profondeur ; la publication les garderait sinon telles quelles (freeze.ts). Une valeur hors des
// bornes du schéma laisse la cible inchangée.
function adaptTarget(target: Target, aims: AthleteAims): Target {
  switch (target.type) {
    case "pace": {
      if (!target.vmaPercent || aims.vmaKmh === null) return target;
      const pace = paceRangeFromVma(aims.vmaKmh, target.vmaPercent.from, target.vmaPercent.to);
      const inRange = (sec: number) => sec >= PACE_MIN_SEC_PER_KM && sec <= PACE_MAX_SEC_PER_KM;
      return inRange(pace.fromSecPerKm) && inRange(pace.toSecPerKm)
        ? { ...target, ...pace }
        : target;
    }
    case "hr": {
      if (target.zone === undefined || target.bpmFrom === undefined || aims.hrMax === null)
        return target;
      const range = hrZoneRange(aims.hrMax, target.zone);
      return range ? { ...target, ...range } : target;
    }
    case "ftp": {
      if (!target.watts || !aims.ftpWatts) return target;
      const ftp = aims.ftpWatts;
      const watts = {
        from: Math.round((ftp * target.from) / 100),
        to: Math.round((ftp * target.to) / 100),
      };
      return watts.from >= 1 && watts.to <= 2000 ? { ...target, watts } : target;
    }
    default:
      return target;
  }
}

function adaptBlock(block: Block, aims: AthleteAims): Block {
  if (block.t === "group")
    return { ...block, items: block.items.map((item) => adaptBlock(item, aims)) };
  if (block.t !== "step" || !block.target) return block;
  const target = adaptTarget(block.target, aims);
  return target === block.target ? block : { ...block, target };
}

function adaptContent(content: AnySessionContent, aims: AthleteAims): AnySessionContent {
  if ("format" in content) {
    return { ...content, items: content.items.map((block) => adaptBlock(block, aims)) };
  }
  if (content.discipline !== "running") return content;
  return {
    ...content,
    items: content.items.map((item) => {
      const adapt = (step: Extract<typeof item, { kind: "step" }>) => {
        const target = step.target;
        if (target?.kind === "pace" && target.vmaPercent && aims.vmaKmh !== null) {
          return {
            ...step,
            target: {
              ...target,
              ...paceRangeFromVma(aims.vmaKmh, target.vmaPercent.from, target.vmaPercent.to),
            },
          };
        }
        if (target?.kind === "hr" && aims.hrMax !== null) {
          const range = hrZoneRange(aims.hrMax, target.zone);
          return range ? { ...step, target: { ...target, ...range } } : step;
        }
        return step;
      };
      if (item.kind === "step") return adapt(item);
      if (item.kind === "repeat") return { ...item, steps: item.steps.map(adapt) };
      return item;
    }),
  };
}

// Le rendez-vous du coach ne se copie pas (detachCoach : en jours fixes, la séance garde son jour ;
// dans l'ordre, elle perd jour et moment, sinon le brouillon serait refusé).
export function adaptSession(
  session: SessionDraft,
  aims: AthleteAims,
  scheduling: Week["scheduling"] = "ordered",
): SessionDraft {
  return { ...detachCoach(session, scheduling), content: adaptContent(session.content, aims) };
}

// Le plan ramené à N semaines : les semaines en trop sont retirées, les manquantes ajoutées vides ;
// les phases sont coupées à la fin du programme. Les fiches du PDF de la source (interrupteurs et
// fiches du coach, tranche 6) suivent la copie.
export function resizePlan(
  plan: Pick<ProgramPlan, "weeks" | "phases" | "fiches">,
  weeksCount: number,
  aims: AthleteAims,
): Pick<ProgramPlan, "weeks" | "phases" | "fiches"> {
  const weeks: Week[] = Array.from({ length: weeksCount }, (_, i) => {
    const week = plan.weeks[i];
    return week
      ? {
          ...week,
          sessions: week.sessions.map((session) => adaptSession(session, aims, week.scheduling)),
        }
      : { index: i + 1, light: false, scheduling: "ordered", sessions: [] };
  });
  const phases = plan.phases
    .filter((phase) => phase.weekFrom <= weeksCount)
    .map((phase) => ({ ...phase, weekTo: Math.min(phase.weekTo, weeksCount) }));
  return { weeks, phases, ...(plan.fiches ? { fiches: plan.fiches } : {}) };
}

// Séances par semaine d'un nouveau programme (revue MVP du 13/11, C15) : parti d'un modèle ou d'un
// ancien programme, il reprend le rythme de sa source (sinon le bandeau annonçait « 3 séances par
// semaine » pour des semaines qui en ont 4) ; parti de zéro, celui choisi dans l'assistant.
export function sessionsPerWeekFor(
  requested: number,
  source: Pick<ProgramPlan, "sessionsPerWeek"> | null,
): number {
  return source ? source.sessionsPerWeek : requested;
}
