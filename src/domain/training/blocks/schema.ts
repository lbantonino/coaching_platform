import { z } from "zod";

import type { Discipline } from "../discipline";
import { PACE_MAX_SEC_PER_KM, PACE_MIN_SEC_PER_KM } from "../pace";
import { HYROX_DIVISIONS, HYROX_STATIONS, itemIdSchema } from "../session-ids";

// ---------------------------------------------------------------------------
// Format v3 d'une séance, « en blocs » (programme en blocs, conception du 08/12/2026) : une suite de
// blocs typés, la même pour tous les sports. Étape façon Garmin, exercice de musculation, groupe
// (répéter, superset, circuit, EMOM, AMRAP, for time) qui contient d'autres blocs, bloc texte.
// L'enveloppe de la séance (titre, jour, moment, rendez-vous…) est celle de la v2 ; seul `content`
// change. On pourra ajouter un type plus tard, jamais en retirer : une publication le garde pour
// toujours.
// ---------------------------------------------------------------------------

const text = (max: number) => z.string().trim().min(1).max(max);
const ordered = "La première borne doit être la plus petite.";

export const SPORTS = [
  "running",
  "strength",
  "hyrox",
  "cycling",
  "swimming",
  "rope",
  "mobility",
  "walking",
  "other",
] as const;
export type Sport = (typeof SPORTS)[number];

export const sportLabels: Record<Sport, string> = {
  running: "Running",
  strength: "Musculation",
  hyrox: "Hyrox",
  cycling: "Vélo",
  swimming: "Natation",
  rope: "Corde à sauter",
  mobility: "Mobilité",
  walking: "Marche",
  other: "Autre",
};

// Les couleurs de l'appli existent pour 4 disciplines : les autres sports prennent celle de l'hybride.
export function disciplineOfSport(sport: Sport): Discipline {
  return sport === "running" || sport === "strength" || sport === "hyrox" ? sport : "hybrid";
}

export const BLOCK_LIMITS = { depth: 3, top: 40, total: 150 } as const;

// --- Cibles -----------------------------------------------------------------
const paceSec = z.number().int().min(PACE_MIN_SEC_PER_KM).max(PACE_MAX_SEC_PER_KM);

export const targetSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("pace"),
      fromSecPerKm: paceSec,
      toSecPerKm: paceSec,
      // % de VMA d'où vient l'allure (figé à la publication), pour la recalculer.
      vmaPercent: z
        .object({ from: z.number().min(40).max(130), to: z.number().min(40).max(130) })
        .optional(),
    })
    .refine((t) => t.fromSecPerKm <= t.toSecPerKm, "La première allure doit être la plus rapide."),
  // Natation : allure aux 100 m.
  z
    .object({
      type: z.literal("pace100"),
      fromSec: z.number().int().min(30).max(600),
      toSec: z.number().int().min(30).max(600),
    })
    .refine((t) => t.fromSec <= t.toSec, ordered),
  // Rameur et SkiErg : allure aux 500 m.
  z
    .object({
      type: z.literal("pace500"),
      fromSec: z.number().int().min(60).max(300),
      toSec: z.number().int().min(60).max(300),
    })
    .refine((t) => t.fromSec <= t.toSec, ordered),
  z
    .object({
      type: z.literal("speed"),
      fromKmh: z.number().min(1).max(80),
      toKmh: z.number().min(1).max(80),
    })
    .refine((t) => t.fromKmh <= t.toKmh, ordered),
  // Zone de FC (Z1 à Z5, OPEN-21), plage en bpm, ou les deux (« Z2 · 129–142 bpm » une fois figée).
  z
    .object({
      type: z.literal("hr"),
      zone: z.number().int().min(1).max(5).optional(),
      bpmFrom: z.number().int().min(30).max(240).optional(),
      bpmTo: z.number().int().min(30).max(240).optional(),
    })
    .refine(
      (t) => (t.bpmFrom === undefined) === (t.bpmTo === undefined),
      "La plage de FC a deux bornes.",
    )
    .refine((t) => t.bpmFrom === undefined || t.bpmFrom <= (t.bpmTo ?? 0), ordered)
    .refine(
      (t) => t.zone !== undefined || t.bpmFrom !== undefined,
      "Une zone ou une plage en bpm.",
    ),
  z
    .object({
      type: z.literal("hrPercent"),
      from: z.number().min(40).max(110),
      to: z.number().min(40).max(110),
    })
    .refine((t) => t.from <= t.to, ordered),
  z
    .object({
      type: z.literal("vma"),
      from: z.number().min(40).max(130),
      to: z.number().min(40).max(130),
    })
    .refine((t) => t.from <= t.to, ordered),
  z
    .object({
      type: z.literal("ftp"),
      from: z.number().min(30).max(200),
      to: z.number().min(30).max(200),
      // Watts calculés depuis la FTP du sportif (figés à la publication).
      watts: z
        .object({
          from: z.number().int().min(1).max(2000),
          to: z.number().int().min(1).max(2000),
        })
        .optional(),
    })
    .refine((t) => t.from <= t.to, ordered),
  z
    .object({
      type: z.literal("watts"),
      from: z.number().int().min(1).max(2000),
      to: z.number().int().min(1).max(2000),
    })
    .refine((t) => t.from <= t.to, ordered),
  z.object({ type: z.literal("rpe"), value: z.number().min(1).max(10) }),
  // « seuil », « allure 10 km », « vite » : un mot pour le sportif.
  z.object({ type: z.literal("named"), name: text(40) }),
]);

// --- Étape ------------------------------------------------------------------
export const measureSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("time"), seconds: z.number().int().min(1).max(36_000) }),
  z.object({ type: z.literal("distance"), meters: z.number().positive().max(100_000) }),
  z.object({ type: z.literal("reps"), reps: z.number().int().min(1).max(500) }),
  // « 5 lignes droites »
  z.object({ type: z.literal("count"), count: z.number().int().min(1).max(100) }),
  z.object({ type: z.literal("open") }),
]);

// Hyrox : charge du coach, ou charge officielle de la catégorie (ses kilos figés à la publication).
export const loadSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("kg"), kg: z.number().min(0).max(500) }),
  z.object({ type: z.literal("official"), kg: z.number().min(0).max(500).optional() }),
]);

export const STEP_ROLES = ["warmup", "work", "recovery", "rest", "cooldown"] as const;
export type StepRole = (typeof STEP_ROLES)[number];

export const stepSchema = z.object({
  id: itemIdSchema,
  t: z.literal("step"),
  // Absent : le sport de la séance.
  sport: z.enum(SPORTS).optional(),
  role: z.enum(STEP_ROLES),
  name: text(60).optional(),
  station: z.enum(HYROX_STATIONS).optional(),
  // « Sled push 4 × 12,5 m »
  sets: z.number().int().min(2).max(20).optional(),
  measure: measureSchema,
  target: targetSchema.optional(),
  load: loadSchema.optional(),
  goalSec: z.number().int().min(1).max(36_000).optional(),
  note: text(200).optional(),
});

// --- Exercice ---------------------------------------------------------------
// Une série : celle de la v2 (répétitions ou secondes, kg ou %, échauffement, RIR), plus « max »,
// des mètres et le RPE. Une série peut n'avoir aucune quantité (« Squat » tout court).
export const setSchema = z
  .object({
    type: z.enum(["warmup", "normal"]),
    repsMin: z.number().int().min(1).max(500).optional(),
    repsMax: z.number().int().min(1).max(500).optional(),
    toFailure: z.literal(true).optional(),
    seconds: z.number().int().min(5).max(600).optional(),
    secondsMax: z.number().int().min(5).max(600).optional(),
    meters: z.number().min(1).max(5000).optional(),
    kg: z.number().min(0).max(1000).optional(),
    pct: z.number().min(1).max(150).optional(),
    rir: z.number().int().min(0).max(10).optional(),
    rpe: z.number().min(1).max(10).optional(),
  })
  .refine(
    (set) => !((set.repsMin !== undefined || set.toFailure) && set.seconds !== undefined),
    "Une série se compte en répétitions ou en secondes, pas les deux.",
  )
  .refine(
    (set) => !(set.toFailure && (set.repsMin !== undefined || set.repsMax !== undefined)),
    "« Max » remplace le nombre de répétitions.",
  )
  .refine(
    (set) => set.repsMax === undefined || (set.repsMin !== undefined && set.repsMax >= set.repsMin),
    "La plage de répétitions va du plus petit au plus grand.",
  )
  .refine(
    (set) =>
      set.secondsMax === undefined || (set.seconds !== undefined && set.secondsMax >= set.seconds),
    "La plage de secondes va du plus petit au plus grand.",
  );

export const exerciseSchema = z
  .object({
    id: itemIdSchema,
    t: z.literal("exercise"),
    exerciseId: z.uuid().optional(),
    // Nom copié depuis la bibliothèque (DB-04).
    name: text(80),
    loadMode: z.enum(["kg", "pct", "bw"]),
    sets: z.array(setSchema).min(1).max(20),
    restSec: z.number().int().min(0).max(1800).optional(),
    tempo: text(20).optional(),
    note: text(200).optional(),
  })
  .refine(
    (exercise) =>
      exercise.loadMode === "pct"
        ? exercise.sets.every((set) => set.pct !== undefined || set.type === "warmup")
        : exercise.sets.every((set) => set.pct === undefined),
    "En kg ou au poids du corps, pas de % ; en % du max, chaque série normale a son %.",
  );

// --- Groupe et texte --------------------------------------------------------
export const GROUP_FORMATS = ["repeat", "superset", "circuit", "emom", "amrap", "fortime"] as const;
export type GroupFormat = (typeof GROUP_FORMATS)[number];

// Titres jusqu'à 120 caractères : la conversion écrit « titre · badge » (80 + 3 + 30).
export const groupSchema = z.object({
  id: itemIdSchema,
  t: z.literal("group"),
  format: z.enum(GROUP_FORMATS),
  // « Répéter × 8 », séries d'un superset, tours d'un circuit.
  times: z.number().int().min(1).max(50).optional(),
  // EMOM, AMRAP.
  minutes: z.number().int().min(1).max(120).optional(),
  timeCapSec: z.number().int().min(1).max(36_000).optional(),
  // Repos après chaque série ou tour.
  restSec: z.number().int().min(0).max(1800).optional(),
  // Natation : « départ toutes les 1:45 ».
  sendoffSec: z.number().int().min(5).max(900).optional(),
  // EMOM : « 30 s de travail », puis repos jusqu'à la minute suivante.
  workSec: z.number().int().min(5).max(60).optional(),
  // « sans la dernière récup »
  skipLastRest: z.boolean().optional(),
  goalSec: z.number().int().min(1).max(36_000).optional(),
  goalRounds: z.number().int().min(1).max(100).optional(),
  loads: z.enum(["coach", "official"]).optional(),
  title: text(120).optional(),
  get items(): z.ZodArray<typeof blockSchema> {
    return z.array(blockSchema).min(1).max(BLOCK_LIMITS.top);
  },
});

// Lignes jusqu'à 1000 caractères : le conseil du coach (v2) en fait autant, et il devient un bloc texte.
export const textSchema = z
  .object({
    id: itemIdSchema,
    t: z.literal("text"),
    title: text(120).optional(),
    lines: z.array(text(1000)).max(20),
  })
  .refine((block) => block.title !== undefined || block.lines.length > 0, "Un titre ou une ligne.");

export const blockSchema = z.discriminatedUnion("t", [
  stepSchema,
  exerciseSchema,
  groupSchema,
  textSchema,
]);

export type Target = z.infer<typeof targetSchema>;
export type Measure = z.infer<typeof measureSchema>;
export type StepLoad = z.infer<typeof loadSchema>;
export type Step = z.infer<typeof stepSchema>;
export type BlockSet = z.infer<typeof setSchema>;
export type Exercise = z.infer<typeof exerciseSchema>;
export type Group = z.infer<typeof groupSchema>;
export type TextBlock3 = z.infer<typeof textSchema>;
export type Block = z.infer<typeof blockSchema>;

// Chaque bloc, en profondeur d'abord ; `depth` = nombre de groupes au-dessus.
export function eachBlock(items: Block[], visit: (block: Block, depth: number) => void): void {
  const walk = (list: Block[], depth: number) => {
    for (const block of list) {
      visit(block, depth);
      if (block.t === "group") walk(block.items, depth + 1);
    }
  };
  walk(items, 0);
}

// --- Contenu et séance publiée ----------------------------------------------
export const blocksContentSchema = z
  .object({
    format: z.literal("blocks"),
    // Discipline de la séance ; une séance mêlée prend celle de son premier effort.
    sport: z.enum(SPORTS),
    // Nom écrit à la main quand sport = "other" (« Aviron »).
    sportName: text(40).optional(),
    // Champ « Charges » : fige une catégorie ; absent = celle du sportif.
    hyroxDivision: z.enum(HYROX_DIVISIONS).optional(),
    // Sans minimum : une séance vidée reste un brouillon valide ; la publication la refuse.
    items: z.array(blockSchema).max(BLOCK_LIMITS.top),
  })
  .superRefine((content, ctx) => {
    if ((content.sport === "other") !== (content.sportName !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["sportName"],
        message: "Un sport écrit à la main a un nom, et seulement lui.",
      });
    }
    let total = 0;
    let tooDeep = false;
    eachBlock(content.items, (block, depth) => {
      total += 1;
      if (block.t === "group" && depth >= BLOCK_LIMITS.depth) tooDeep = true;
    });
    if (tooDeep) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: `Au plus ${BLOCK_LIMITS.depth} niveaux de groupes imbriqués.`,
      });
    }
    if (total > BLOCK_LIMITS.total) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: `Au plus ${BLOCK_LIMITS.total} blocs dans une séance.`,
      });
    }
  });

export type SessionContentV3 = z.infer<typeof blocksContentSchema>;
