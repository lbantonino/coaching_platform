import { freezeBlocks } from "./blocks/freeze";
import { blocksOfSession } from "./blocks/from-v2";
import {
  BLOCK_LIMITS,
  blocksContentSchema,
  eachBlock,
  type SessionContentV3,
} from "./blocks/schema";
import type { OneRepMax } from "./aims";
import type { AthleteSex } from "./hyrox-official";
import { BLANK_EXERCISE_NAME, BLANK_SESSION_TITLE } from "./plan-edit";
import { planSessions, weekName, type HyroxDivision, type ProgramDraft } from "./program-plan";
import {
  orderedSessions,
  plannedDate,
  scheduleWarnings,
  sessionDay,
  weekMonday,
} from "./scheduling";
import type { PublishedSessionV3, SessionDraft, Weekday } from "./session-v2";
import { settleDiscipline } from "./program-discipline";
import { EMPTY_FICHES, type PublishedReperes } from "./pdf/fiche-settings";

// Publier un brouillon (08) : règles PURES, testées par Vitest. La fonction SQL publish_program
// enregistre ce que construit buildPublication, dans une seule transaction.

// Ce qu'on sait du sportif pour calculer les valeurs (D-153).
export type AimContext = {
  hrMax: number | null;
  // VMA en km/h : figer une cible en % de VMA en allure. Facultative comme la FTP.
  vmaKmh?: number | null;
  // FTP vélo en watts (dernier repère « FTP ») : figer une cible vélo en % FTP. Facultatif : les
  // contextes sans vélo (tests, anciens appels) n'ont pas à la fournir.
  ftpWatts?: number | null;
  // Max par exercice de la Bibliothèque (repère relié, C-11 ; estimé si plusieurs répétitions).
  maxByExercise: ReadonlyMap<string, OneRepMax>;
  hyroxDivision: HyroxDivision | null;
  sex: AthleteSex;
};

// ---------------------------------------------------------------------------
// Figer les valeurs calculées : voir blocks/freeze.ts (FC, % du max, charges officielles, FTP, VMA).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Construire la version publiée : la photo du programme et une ligne par séance, numérotée dans
// l'ordre de la semaine (en jours fixes : l'ordre des jours, BR-03), datée si elle a un jour.
// ---------------------------------------------------------------------------
export type PublicationSession = {
  key: string;
  weekIndex: number;
  slotIndex: number;
  plannedDate?: string;
  plannedTime?: string;
  content: PublishedSessionV3;
};

export type Publication = {
  title: string;
  discipline: ProgramDraft["discipline"];
  startDate: string;
  weeksCount: number;
  snapshot: Record<string, unknown>;
  sessions: PublicationSession[];
};

// Toute publication est au format en blocs (v3) : une séance v2 du brouillon y passe sans perte,
// l'objectif et le conseil devenant les blocs texte « Objectif » et « Conseil ».
function publishedSession(session: SessionDraft, ctx: AimContext): PublishedSessionV3 {
  return {
    schemaVersion: 3,
    title: session.title,
    sessionType: session.sessionType,
    durationMinutes: session.durationMinutes,
    content: freezeBlocks(blocksOfSession(session), ctx),
    ...(session.fixedDay ? { fixedDay: session.fixedDay } : {}),
    ...(session.fixedTime ? { fixedTime: session.fixedTime } : {}),
    ...(session.moment ? { moment: session.moment } : {}),
    athleteCanMove: session.athleteCanMove,
    ...(session.withCoach ? { withCoach: session.withCoach } : {}),
  };
}

// reperes : les repères du sportif figés pour la fiche « Repères » du PDF (absents sans sportif).
export function buildPublication(
  draft: ProgramDraft,
  ctx: AimContext,
  reperes?: PublishedReperes,
): Publication {
  // Une page blanche (« other », automatique) publie la discipline de ses séances écrites (I5).
  const discipline = settleDiscipline(draft);
  const sessions: PublicationSession[] = [];
  for (const week of draft.weeks) {
    orderedSessions(week).forEach((session, i) => {
      const day: Weekday | null = week.scheduling === "fixed" ? sessionDay(session) : null;
      const date =
        session.withCoach?.date ??
        (day ? plannedDate(draft.startDate, week.index, day) : undefined);
      const time =
        session.withCoach?.time ?? (week.scheduling === "fixed" ? session.fixedTime : undefined);
      sessions.push({
        key: session.key,
        weekIndex: week.index,
        slotIndex: i + 1,
        ...(date ? { plannedDate: date } : {}),
        ...(time ? { plannedTime: time } : {}),
        content: publishedSession(session, ctx),
      });
    });
  }
  return {
    title: draft.title,
    discipline,
    startDate: draft.startDate,
    weeksCount: draft.weeks.length,
    snapshot: {
      schemaVersion: 3,
      title: draft.title,
      discipline,
      startDate: draft.startDate,
      weeksCount: draft.weeks.length,
      sessionsPerWeek: draft.sessionsPerWeek,
      aimDefaults: draft.aimDefaults,
      ...(draft.goal ? { goal: draft.goal } : {}),
      phases: draft.phases,
      // « label » : le nom de la semaine, sinon de sa phase, lu par l'agenda comme en v1.
      weeks: draft.weeks.map((week) => ({
        index: week.index,
        label: weekName(draft, week.index),
        light: week.light,
        scheduling: week.scheduling,
      })),
      // Le PDF de la version lit ces réglages et ces repères, jamais ceux du brouillon suivant.
      fiches: draft.fiches ?? EMPTY_FICHES,
      ...(reperes ? { reperes } : {}),
    },
    sessions,
  };
}

// ---------------------------------------------------------------------------
// Avant de publier (fenêtre 08) : ce qui bloque, et ce qui mérite seulement un avertissement.
// ---------------------------------------------------------------------------
export type PublishIssue = {
  level: "blocking" | "warning";
  code:
    | "no_session"
    | "overlap"
    | "empty_week"
    | "moment_missing"
    | "unavailable_day"
    | "pct_without_max"
    | "official_without_division"
    | "hr_without_max"
    | "coach_session_missing"
    | "coach_date_mismatch"
    | "incomplete_session"
    | "empty_session"
    | "invalid_session";
  message: string;
  weekIndex?: number;
  sessionKey?: string;
};

// Un groupe par genre de problème, bloquants d'abord (« 3 semaines sans séance. ») : la fenêtre
// « Publier » de l'éditeur et la carte « Publier le programme » de l'Assistant IA (lot 3b). Le groupe
// garde la semaine du premier problème (« Voir »).
const ISSUE_GROUPS: Record<PublishIssue["code"], (count: number) => string> = {
  no_session: () => "Ajoute au moins une séance avant de publier.",
  overlap: (n) => `Les dates chevauchent ${n} programmes publiés.`,
  empty_week: (n) => `${n} semaines sans séance.`,
  moment_missing: (n) => `${n} semaines avec plusieurs séances un même jour, sans moment.`,
  unavailable_day: (n) => `${n} séances tombent un jour où le sportif n'est pas disponible.`,
  pct_without_max: (n) => `${n} exercices en % sans max connu (les kg ne sont pas calculés).`,
  official_without_division: (n) => `${n} séances aux charges officielles sans division Hyrox.`,
  hr_without_max: (n) => `${n} étapes en zone de FC sans plage en bpm (FC max inconnue).`,
  coach_session_missing: (n) => `${n} rendez-vous du coach n'existent plus.`,
  coach_date_mismatch: (n) => `${n} rendez-vous du coach hors de leur semaine.`,
  incomplete_session: (n) => `${n} séances à compléter.`,
  empty_session: (n) => `${n} séances vides.`,
  invalid_session: (n) => `${n} séances trop longues pour être publiées.`,
};

export function groupPublishIssues(issues: PublishIssue[]): PublishIssue[] {
  const sorted = [
    ...issues.filter((issue) => issue.level === "blocking"),
    ...issues.filter((issue) => issue.level === "warning"),
  ];
  return [...new Set(sorted.map((issue) => issue.code))].map((code) => {
    const items = sorted.filter((issue) => issue.code === code);
    const first = items[0] as PublishIssue;
    return {
      ...first,
      message: items.length > 1 ? ISSUE_GROUPS[code](items.length) : first.message,
    };
  });
}

export type PublishContext = AimContext & {
  // Autres programmes PUBLIÉS du même sportif (C-8 : pas de chevauchement).
  otherPublished: { title: string; startDate: string; weeksCount: number }[];
  availableDays: readonly Weekday[];
  // Séances encadrées existantes de l'organisation (pour les séances « avec le coach »).
  coachSessionIds: ReadonlySet<string>;
};

const addDays = (isoDate: string, days: number) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// Ce qu'une séance en blocs demande au sportif pour être figée : un exercice « Exercice à choisir »,
// un % sans max, une charge officielle, une zone de FC sans plage en bpm.
function blocksNeeds(content: SessionContentV3, ctx: AimContext) {
  const needs = { blankExercise: false, pctWithoutMax: false, official: false, hrZone: false };
  eachBlock(content.items, (block) => {
    if (block.t === "exercise") {
      if (block.name === BLANK_EXERCISE_NAME && !block.exerciseId) needs.blankExercise = true;
      if (
        block.loadMode === "pct" &&
        (!block.exerciseId || !ctx.maxByExercise.has(block.exerciseId))
      ) {
        needs.pctWithoutMax = true;
      }
    }
    if (block.t === "step") {
      if (block.load?.type === "official" && block.station) needs.official = true;
      if (
        block.target?.type === "hr" &&
        block.target.zone !== undefined &&
        block.target.bpmFrom === undefined
      ) {
        needs.hrZone = true;
      }
    }
  });
  return needs;
}

export function validateForPublish(draft: ProgramDraft, ctx: PublishContext): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const all = planSessions(draft);
  if (all.length === 0) {
    issues.push({
      level: "blocking",
      code: "no_session",
      message: "Ajoute au moins une séance avant de publier.",
    });
  }

  const end = addDays(draft.startDate, draft.weeks.length * 7);
  for (const other of ctx.otherPublished) {
    const otherEnd = addDays(other.startDate, other.weeksCount * 7);
    if (draft.startDate < otherEnd && other.startDate < end) {
      issues.push({
        level: "blocking",
        code: "overlap",
        message: `Les dates chevauchent le programme publié « ${other.title} ».`,
      });
    }
  }

  for (const week of draft.weeks) {
    if (week.sessions.length === 0) {
      issues.push({
        level: "warning",
        code: "empty_week",
        weekIndex: week.index,
        message: `Semaine ${week.index} sans séance.`,
      });
    }
    for (const warning of scheduleWarnings(week, ctx.availableDays)) {
      issues.push(
        warning.code === "moment_missing"
          ? {
              level: "warning",
              code: "moment_missing",
              weekIndex: week.index,
              message: `Semaine ${week.index} : plusieurs séances le même jour sans moment (matin, soir…).`,
            }
          : {
              level: "warning",
              code: "unavailable_day",
              weekIndex: week.index,
              sessionKey: warning.key,
              message: `Semaine ${week.index} : une séance tombe un jour où le sportif n'est pas disponible.`,
            },
      );
    }
  }

  for (const { week, session } of all) {
    const where = { weekIndex: week.index, sessionKey: session.key };
    const label = `Semaine ${week.index} · ${session.title}`;
    if (session.withCoach && !ctx.coachSessionIds.has(session.withCoach.coachSessionId)) {
      issues.push({
        level: "warning",
        code: "coach_session_missing",
        ...where,
        message: `${label} : le rendez-vous du coach n'existe plus.`,
      });
    } else if (session.withCoach) {
      // Revue MVP du 13/11 (B5) : le rendez-vous est daté ; s'il ne tombe plus dans SA semaine (dates
      // du programme changées, ancienne copie), la séance s'afficherait au mauvais endroit.
      const monday = weekMonday(draft.startDate, week.index);
      if (session.withCoach.date < monday || session.withCoach.date > addDays(monday, 6)) {
        issues.push({
          level: "warning",
          code: "coach_date_mismatch",
          ...where,
          message: `${label} : le rendez-vous du coach n'est pas dans cette semaine.`,
        });
      }
    }
    // Toute séance se publie en blocs : les vérifications portent sur sa forme en blocs.
    const content = blocksOfSession(session);
    const needs = blocksNeeds(content, ctx);
    // Revue MVP du 13/11 (C24) : une séance ajoutée puis jamais remplie part telle quelle chez le
    // sportif (« Nouvelle séance », « Exercice à choisir »).
    if (session.title === BLANK_SESSION_TITLE || needs.blankExercise) {
      issues.push({
        level: "warning",
        code: "incomplete_session",
        ...where,
        message: `${label} : séance à compléter${needs.blankExercise ? " (exercice à choisir)" : ""}.`,
      });
    }
    if (content.items.length === 0) {
      issues.push({
        level: "blocking",
        code: "empty_session",
        ...where,
        message: `La séance « ${session.title} » (semaine ${week.index}) est vide.`,
      });
      continue;
    }
    // Une ancienne séance (v2) peut dépasser les plafonds des blocs : publiée telle quelle, elle
    // disparaîtrait de la fiche du sportif et du PDF (lecture validée). On la bloque plutôt.
    if (!blocksContentSchema.safeParse(content).success) {
      issues.push({
        level: "blocking",
        code: "invalid_session",
        ...where,
        message: `${label} : séance trop longue pour être publiée (au plus ${BLOCK_LIMITS.top} blocs, ${BLOCK_LIMITS.total} en tout) : raccourcis-la.`,
      });
      continue;
    }
    if (needs.pctWithoutMax) {
      issues.push({
        level: "warning",
        code: "pct_without_max",
        ...where,
        message: `${label} : un % sans max connu (les kg ne sont pas calculés).`,
      });
    }
    const division = content.hyroxDivision ?? ctx.hyroxDivision;
    const known =
      division !== null && (division !== "relay" || ctx.sex === "female" || ctx.sex === "male");
    if (needs.official && !known) {
      issues.push({
        level: "warning",
        code: "official_without_division",
        ...where,
        message: `${label} : charges officielles sans division Hyrox connue.`,
      });
    }
    if (needs.hrZone && ctx.hrMax === null) {
      issues.push({
        level: "warning",
        code: "hr_without_max",
        ...where,
        message: `${label} : zone de FC sans plage en bpm (FC max inconnue).`,
      });
    }
  }
  return issues;
}
