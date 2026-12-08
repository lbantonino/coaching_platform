import { programSessionSchema, upgradeV1Session } from "../program-session";
import {
  publishedSessionSchema,
  type HyroxBlock,
  type HyroxLine,
  type RunRepeat,
  type RunStep,
  type SessionBody,
  type SessionContent,
  type SessionMoment,
  type StrengthExercise,
  type TextBlock,
  type Weekday,
} from "../session-v2";
import {
  publishedSessionV3Schema,
  type Block,
  type Exercise,
  type Group,
  type SessionContentV3,
  type Step,
  type Target,
  type TextBlock3,
} from "./schema";

// Lecture des séances v1 et v2 au format en blocs (v3), sans perte : chaque nombre et chaque texte
// de la séance d'origine se retrouve dans les blocs (tests/unit/blocks-no-loss.test.ts). Rien n'est
// réécrit en base : la conversion a lieu à chaque lecture.
//
// Pas de `blocksContentSchema.parse` ici : une séance v2 valide peut dépasser les plafonds de la v3
// (40 éléments + objectif + conseil, blocs Hyrox « simple » mis à plat). La refuser ferait disparaître
// une séance publiée de la fiche et du PDF ; les tests vérifient le schéma sur toutes les données connues.

// « 45 s », « 2 min », « 1 min 30 », « 80 min ».
function durationText(total: number): string {
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds ? `${minutes} min ${String(seconds).padStart(2, "0")}` : `${minutes} min`;
}

// « 12:00 », « 1:15:00 ».
function clockText(total: number): string {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const mmss = `${String(minutes).padStart(hours ? 2 : 1, "0")}:${String(total % 60).padStart(2, "0")}`;
  return hours ? `${hours}:${mmss}` : mmss;
}

// --- Course -----------------------------------------------------------------
function runTarget(target: NonNullable<RunStep["target"]>): Target {
  if (target.kind === "pace") {
    return {
      type: "pace",
      fromSecPerKm: target.fromSecPerKm,
      toSecPerKm: target.toSecPerKm,
      ...(target.vmaPercent ? { vmaPercent: target.vmaPercent } : {}),
    };
  }
  return {
    type: "hr",
    zone: target.zone,
    ...(target.bpmFrom !== undefined ? { bpmFrom: target.bpmFrom, bpmTo: target.bpmTo } : {}),
  };
}

function runStep(step: RunStep): Step {
  return {
    id: step.id,
    t: "step",
    role: step.role === "run" ? "work" : step.role,
    ...(step.label ? { name: step.label } : {}),
    measure: step.measure,
    ...(step.target ? { target: runTarget(step.target) } : {}),
    ...(step.note ? { note: step.note } : {}),
  };
}

function runRepeat(repeat: RunRepeat): Group {
  return {
    id: repeat.id,
    t: "group",
    format: "repeat",
    times: repeat.times,
    items: repeat.steps.map(runStep),
  };
}

// --- Musculation ------------------------------------------------------------
function exercise(item: StrengthExercise): Exercise {
  return {
    id: item.id,
    t: "exercise",
    ...(item.exerciseId ? { exerciseId: item.exerciseId } : {}),
    name: item.name,
    loadMode: item.loadMode,
    sets: item.sets.map((set) => ({ ...set })),
    ...(item.restSec !== undefined ? { restSec: item.restSec } : {}),
    ...(item.tempo ? { tempo: item.tempo } : {}),
    ...(item.cue ? { note: item.cue } : {}),
  };
}

const textOf = (id: string, title: string, line: string): TextBlock3 => ({
  id,
  t: "text",
  title,
  lines: [line],
});

// --- Blocs texte ------------------------------------------------------------
// « Fractionné » + « 6 × 1000 m » -> « Fractionné · 6 × 1000 m » ; les lignes répétées vont dans
// un groupe Répéter, les autres lignes à sa suite.
function textBlock(block: TextBlock): Block[] {
  const title = block.badge ? `${block.title} · ${block.badge}` : block.title;
  if (!block.repeat) return [{ id: block.id, t: "text", title, lines: block.lines }];
  const group: Group = {
    id: block.id,
    t: "group",
    format: "repeat",
    times: block.repeat.times,
    title,
    items: [{ id: `${block.id}-r`, t: "text", lines: block.repeat.lines }],
  };
  return block.lines.length > 0
    ? [group, { id: `${block.id}-n`, t: "text", lines: block.lines }]
    : [group];
}

// --- Hyrox ------------------------------------------------------------------
const pace500 = (sec?: number): { target: Target } | Record<string, never> =>
  sec ? { target: { type: "pace500", fromSec: sec, toSec: sec } } : {};
const goal = (sec?: number) => (sec ? { goalSec: sec } : {});

function hyroxLine(line: HyroxLine): Block {
  switch (line.kind) {
    case "run":
      return {
        id: line.id,
        t: "step",
        sport: "running",
        role: "work",
        measure: { type: "distance", meters: line.meters },
        ...(line.paceSecPerKm
          ? {
              target: {
                type: "pace" as const,
                fromSecPerKm: line.paceSecPerKm,
                toSecPerKm: line.paceSecPerKm,
              },
            }
          : {}),
        ...goal(line.targetSec),
      };
    case "station": {
      const measure: Step["measure"] =
        line.meters !== undefined
          ? { type: "distance", meters: line.meters }
          : line.reps !== undefined
            ? { type: "reps", reps: line.reps }
            : { type: "open" };
      // Mètres ET répétitions : la mesure garde les mètres, la note les répétitions.
      const note = [
        line.meters !== undefined && line.reps !== undefined ? `${line.reps} répétitions` : null,
        line.note ?? null,
      ].filter((part): part is string => part !== null);
      const load: Step["load"] =
        line.loadSource === "official"
          ? { type: "official", ...(line.loadKg !== undefined ? { kg: line.loadKg } : {}) }
          : line.loadKg !== undefined
            ? { type: "kg", kg: line.loadKg }
            : undefined;
      return {
        id: line.id,
        t: "step",
        role: "work",
        station: line.station,
        measure,
        ...pace500(line.pacePer500m),
        ...(load ? { load } : {}),
        ...goal(line.targetSec),
        ...(note.length > 0 ? { note: note.join(" · ") } : {}),
      };
    }
    case "erg":
      return {
        id: line.id,
        t: "step",
        ...(line.machine === "bike" ? { sport: "cycling" as const } : {}),
        role: "work",
        ...(line.machine === "bike" ? { name: "Bike" } : { station: line.machine }),
        measure:
          line.meters !== undefined
            ? { type: "distance", meters: line.meters }
            : line.seconds !== undefined
              ? { type: "time", seconds: line.seconds }
              : { type: "open" },
        ...pace500(line.pacePer500m),
        ...goal(line.targetSec),
      };
    case "transition":
      return {
        id: line.id,
        t: "step",
        role: "rest",
        name: "Transition",
        measure: { type: "time", seconds: line.seconds },
      };
    case "exercise":
      return {
        id: line.id,
        t: "exercise",
        ...(line.exerciseId ? { exerciseId: line.exerciseId } : {}),
        name: line.name,
        loadMode: line.loadKg !== undefined ? "kg" : "bw",
        sets: [
          {
            type: "normal",
            ...(line.reps !== undefined ? { repsMin: line.reps } : {}),
            ...(line.meters !== undefined ? { meters: line.meters } : {}),
            ...(line.loadKg !== undefined ? { kg: line.loadKg } : {}),
          },
        ],
      };
  }
}

const GROUP_OF: Record<Exclude<HyroxBlock["format"], "simple">, Group["format"]> = {
  circuit: "circuit",
  for_time: "fortime",
  amrap: "amrap",
  emom: "emom",
  intervals: "repeat",
  simulation: "fortime",
};

function hyroxBlock(block: HyroxBlock): Block[] {
  const lines = block.lines.map(hyroxLine);
  if (block.format === "simple" && !(block.rounds && block.rounds >= 2)) {
    // Un bloc simple n'est qu'un titre : ses réglages deviennent des lignes, ses lignes suivent à plat.
    const settings = [
      ...(block.restSec ? [`Repos ${durationText(block.restSec)}`] : []),
      ...(block.targetSec ? [`Temps cible ${clockText(block.targetSec)}`] : []),
      ...(block.timeCapSec ? [`Limite ${durationText(block.timeCapSec)}`] : []),
      ...(block.targetRounds ? [`Objectif ${block.targetRounds} tours`] : []),
    ];
    return [{ id: block.id, t: "text", title: block.title ?? "Bloc", lines: settings }, ...lines];
  }
  const format = block.format === "simple" ? "repeat" : GROUP_OF[block.format];
  // AMRAP et EMOM sans limite : la v2 lisait le temps cible comme leur durée (« AMRAP 15 min »).
  const windowOnly =
    (format === "amrap" || format === "emom") && !block.timeCapSec && block.targetSec;
  const times = block.format === "intervals" ? (block.rounds ?? 1) : block.rounds;
  const title = block.title ?? (block.format === "simulation" ? "Simulation" : undefined);
  return [
    {
      id: block.id,
      t: "group",
      format,
      ...(times !== undefined ? { times } : {}),
      ...(windowOnly ? { timeCapSec: block.targetSec } : {}),
      ...(block.timeCapSec ? { timeCapSec: block.timeCapSec } : {}),
      ...(block.restSec !== undefined ? { restSec: block.restSec } : {}),
      ...(!windowOnly ? goal(block.targetSec) : {}),
      ...(block.targetRounds ? { goalRounds: block.targetRounds } : {}),
      loads: block.loads,
      ...(title ? { title } : {}),
      items: lines,
    },
  ];
}

// --- Contenu, séance --------------------------------------------------------
export function contentFromV2(content: SessionContent): SessionContentV3 {
  switch (content.discipline) {
    case "running":
      return {
        format: "blocks",
        sport: "running",
        items: content.items.flatMap((item) =>
          item.kind === "step"
            ? [runStep(item)]
            : item.kind === "repeat"
              ? [runRepeat(item)]
              : textBlock(item),
        ),
      };
    case "strength":
      return {
        format: "blocks",
        sport: "strength",
        items: [
          ...(content.warmup ? [textOf("warmup", "Échauffement", content.warmup)] : []),
          ...content.items.flatMap((item): Block[] => {
            switch (item.kind) {
              case "exercise":
                return [exercise(item)];
              case "superset":
                return [
                  {
                    id: item.id,
                    t: "group",
                    format: "superset",
                    times: item.rounds,
                    ...(item.restSec !== undefined ? { restSec: item.restSec } : {}),
                    items: item.exercises.map(exercise),
                  },
                ];
              case "emom":
                return [
                  {
                    id: item.id,
                    t: "group",
                    format: "emom",
                    minutes: item.minutes,
                    ...(item.workSec ? { workSec: item.workSec } : {}),
                    items: item.exercises.map(exercise),
                  },
                ];
              case "text":
                return textBlock(item);
            }
          }),
          ...(content.cooldown ? [textOf("cooldown", "Retour au calme", content.cooldown)] : []),
        ],
      };
    case "hyrox":
      return {
        format: "blocks",
        sport: "hyrox",
        items: content.items.flatMap((item) =>
          item.kind === "block" ? hyroxBlock(item) : textBlock(item),
        ),
      };
    case "hybrid":
      return {
        format: "blocks",
        sport: "other",
        sportName: "Hybride",
        items: content.items.flatMap(textBlock),
      };
  }
}

// L'objectif en tête, le conseil à la fin : des blocs texte comme les autres.
function withEnvelope(
  content: SessionContentV3,
  objective?: string,
  coachTip?: string,
): SessionContentV3 {
  return {
    ...content,
    items: [
      ...(objective ? [textOf("objective", "Objectif", objective)] : []),
      ...content.items,
      ...(coachTip ? [textOf("tip", "Conseil", coachTip)] : []),
    ],
  };
}

export function blocksOfSession(
  session: Pick<SessionBody, "content" | "objective" | "coachTip">,
): SessionContentV3 {
  return withEnvelope(contentFromV2(session.content), session.objective, session.coachTip);
}

export type ReadSession = {
  version: 1 | 2 | 3;
  title: string;
  sessionType: string;
  durationMinutes: number;
  moment?: SessionMoment;
  fixedDay?: Weekday;
  fixedTime?: string;
  athleteCanMove: boolean;
  coachSessionId?: string;
  content: SessionContentV3;
};

// Une séance figée (publication_sessions.session_json), quelle que soit sa version ; null si elle est
// mal formée (écartée plutôt qu'affichée de travers).
export function readStoredSession(value: unknown): ReadSession | null {
  if (typeof value !== "object" || value === null) return null;
  if ("schemaVersion" in value) {
    const parsed =
      value.schemaVersion === 3
        ? publishedSessionV3Schema.safeParse(value)
        : publishedSessionSchema.safeParse(value);
    if (!parsed.success) return null;
    const session = parsed.data;
    const content =
      session.schemaVersion === 3
        ? withEnvelope(session.content, session.objective, session.coachTip)
        : blocksOfSession(session);
    return {
      version: session.schemaVersion,
      title: session.title,
      sessionType: session.sessionType,
      durationMinutes: session.durationMinutes,
      ...(session.moment ? { moment: session.moment } : {}),
      ...(session.fixedDay ? { fixedDay: session.fixedDay } : {}),
      ...(session.fixedTime ? { fixedTime: session.fixedTime } : {}),
      athleteCanMove: session.athleteCanMove,
      ...(session.withCoach ? { coachSessionId: session.withCoach.coachSessionId } : {}),
      content,
    };
  }
  const v1 = programSessionSchema.safeParse(value);
  if (!v1.success) return null;
  const draft = upgradeV1Session(v1.data, "v1");
  return {
    version: 1,
    title: draft.title,
    sessionType: draft.sessionType,
    durationMinutes: draft.durationMinutes,
    athleteCanMove: false,
    ...(v1.data.withCoach ? { coachSessionId: v1.data.withCoach.sessionId } : {}),
    content: blocksOfSession(draft),
  };
}
