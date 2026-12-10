import { kgFromPercent } from "../aims";
import {
  blocksHeadline,
  formatDistance,
  formatDuration,
  groupText,
  quantityText,
  setLoadText,
} from "../blocks/text";
import type { Block, Exercise, Group, SessionContentV3 } from "../blocks/schema";
import { glossaryFor, programTexts } from "../glossary";
import {
  hyroxDivisionLabels,
  hyroxStationLabels,
  HYROX_STATION_RULES,
  officialLoadKg,
} from "../hyrox-official";
import { formatPace } from "../pace";
import type { HyroxDivision } from "../program-plan";
import { HYROX_STATIONS } from "../session-v2";
import { paceAtPercent } from "../vma";
import type { BookTone } from "./book-session";
import type { FicheSettings, PublishedReperes } from "./fiche-settings";

// Les FICHES du PDF (tranche 6, maquette v18) : une par séance de musculation différente (ses
// exercices et ses charges semaine par semaine), une Hyrox s'il y a une séance Hyrox écrite (stations,
// volumes et charges officiels), celles du coach en texte libre, les Repères du sportif, puis les
// Abréviations (lot 1) si le programme en écrit. Le coach coupe celles qu'il ne veut pas
// (FicheSettings.off). Fonctions pures, testées par Vitest.

export type FicheKind = "force" | "hyrox" | "mine" | "reperes" | "lexique";

export type FicheMeta = {
  key: string;
  kind: FicheKind;
  title: string;
  sub: string;
  source: string;
  tone: BookTone | null;
  on: boolean;
};

export type FicheCell = { text: string; sub?: string; strong?: boolean };
export type FicheBlock =
  | { kind: "kicker"; text: string }
  // `grow` : la largeur relative de chaque colonne ; sans, la première est 1,6 fois plus large.
  | { kind: "table"; head: string[]; rows: FicheCell[][]; grow?: number[] }
  | { kind: "para"; lines: string[] }
  | { kind: "list"; items: string[] }
  | { kind: "tip"; text: string };

export type BookFiche = FicheMeta & { anchor: string; lead: string | null; blocks: FicheBlock[] };

type FicheTable = Extract<FicheBlock, { kind: "table" }>;
// La largeur relative d'une colonne, pour le PDF et pour l'estimation des hauteurs.
export const columnGrow = (table: FicheTable, i: number): number =>
  table.grow?.[i] ?? (i === 0 ? 1.6 : 1);

// Ce qu'il faut pour savoir quelles fiches existent (le PDF, et la feuille « Fiches du PDF »).
export type FicheSource = {
  athleteName: string | null;
  weeks: {
    index: number;
    light: boolean;
    sessions: { title: string; content: SessionContentV3; durationMinutes: number }[];
  }[];
  fiches: FicheSettings;
};

export type FicheContentSource = FicheSource & {
  version: number | null;
  reperes: PublishedReperes | null;
  hyroxDivision: HyroxDivision | null;
};

export const NBSP = " ";
export const quoted = (text: string) => `«${NBSP}${text}${NBSP}»`;
const nf = (value: number) => String(Math.round(value * 1000) / 1000).replace(".", ",");
// « de Inès » -> « d'Inès ».
export const of = (name: string) =>
  /^[aeiouyhâàéèêëîïôöûüœ]/i.test(name) ? `d'${name}` : `de ${name}`;
const firstName = (name: string) => name.split(" ")[0] ?? name;

const written = (content: SessionContentV3) => content.items.length > 0;
// Une séance de musculation n'a sa fiche que si elle a au moins un exercice (relecture de la tranche
// 6, I2) : en texte libre, encore vide ou venue d'une ancienne séance convertie, elle n'en a pas.
const hasExercise = (content: SessionContentV3): boolean =>
  content.sport === "strength" && exercisesOf(content.items).length > 0;
const isForceOf = (session: { title: string; content: SessionContentV3 }, key: string) =>
  hasExercise(session.content) && forceKey(session.title) === key;

// « force-force-et-gainage » : une fiche par séance de musculation de même nom.
export function forceKey(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
  return `force-${slug || "x"}`;
}

export function ficheKeyOf(content: SessionContentV3, title: string): string | null {
  if (!written(content)) return null;
  if (content.sport === "strength") return hasExercise(content) ? forceKey(title) : null;
  if (content.sport === "hyrox") return "hyrox";
  return null;
}

function autoFiches(source: FicheSource): Omit<FicheMeta, "on">[] {
  const out: Omit<FicheMeta, "on">[] = [];
  const seen = new Set<string>();
  for (const week of source.weeks) {
    for (const session of week.sessions) {
      if (!hasExercise(session.content)) continue;
      const key = forceKey(session.title);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        kind: "force",
        title: session.title,
        sub: "Musculation : exercices, charges semaine par semaine",
        source: `Exercices et charges, tirés de la séance ${quoted(session.title)}`,
        tone: "strength",
      });
    }
  }
  const hasHyrox = source.weeks.some((week) =>
    week.sessions.some((session) => session.content.sport === "hyrox" && written(session.content)),
  );
  if (hasHyrox) {
    out.push({
      key: "hyrox",
      kind: "hyrox",
      title: "Hyrox",
      sub: "Stations, volumes et charges officiels",
      source: "Stations et charges, tirées des séances Hyrox",
      tone: "hyrox",
    });
  }
  out.push({
    key: "reperes",
    kind: "reperes",
    title: "Repères",
    sub: "Allures, watts et charges du sportif",
    source: source.athleteName
      ? `Allures, watts et charges ${of(firstName(source.athleteName))}, tirés de son profil`
      : "Allures, watts et charges, tirés du profil du sportif",
    tone: null,
  });
  if (glossaryFor(lexiconTexts(source)).length > 0) {
    out.push({
      key: "abreviations",
      kind: "lexique",
      title: "Abréviations",
      sub: "Les mots techniques du programme, expliqués",
      source: "Repérées dans les séances de ce programme",
      tone: null,
    });
  }
  return out;
}

// Toutes les fiches, dans l'ordre du PDF : musculation, Hyrox, celles du coach, les Repères, puis
// les Abréviations.
export function allFiches(source: FicheSource): FicheMeta[] {
  const auto = autoFiches(source).map((fiche) => ({
    ...fiche,
    on: !source.fiches.off.includes(fiche.key),
  }));
  const mine: FicheMeta[] = source.fiches.mine.map((fiche) => ({
    key: `mine-${fiche.id}`,
    kind: "mine",
    title: fiche.title.trim() || "Fiche sans titre",
    sub: "Fiche du coach",
    source: "Ta fiche, en texte libre",
    tone: null,
    on: fiche.on,
  }));
  return [
    ...auto.filter((fiche) => fiche.kind === "force" || fiche.kind === "hyrox"),
    ...mine,
    ...auto.filter((fiche) => fiche.kind === "reperes"),
    ...auto.filter((fiche) => fiche.kind === "lexique"),
  ];
}

export const activeFiches = (source: FicheSource) => allFiches(source).filter((fiche) => fiche.on);

// --- Fiche du coach -----------------------------------------------------------
// Une ligne qui commence par « - », « • », « * » ou « – » devient une puce ; une ligne vide sépare
// deux paragraphes.
export function ficheParagraphs(text: string): FicheBlock[] {
  const out: FicheBlock[] = [];
  let lines: string[] = [];
  let items: string[] = [];
  const endPara = () => {
    if (lines.length) out.push({ kind: "para", lines });
    lines = [];
  };
  const endList = () => {
    if (items.length) out.push({ kind: "list", items });
    items = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = /^[-•*–]\s*(.+)$/.exec(line);
    if (bullet?.[1]) {
      endPara();
      items.push(bullet[1]);
    } else if (!line) {
      endPara();
      endList();
    } else {
      endList();
      lines.push(line);
    }
  }
  endPara();
  endList();
  // Un titre seul (relecture, M7) : rien sous le titre, plutôt qu'une phrase qui ressemble à une erreur.
  return out;
}

// --- Musculation ----------------------------------------------------------------
type Found = { exercise: Exercise; group: Group | null };

function exercisesOf(items: Block[], group: Group | null = null): Found[] {
  return items.flatMap((block): Found[] => {
    if (block.t === "group") return exercisesOf(block.items, block);
    return block.t === "exercise" ? [{ exercise: block, group }] : [];
  });
}

const normalSets = (exercise: Exercise) => {
  const normal = exercise.sets.filter((set) => set.type === "normal");
  return normal.length > 0 ? normal : exercise.sets;
};

function repsCell(exercise: Exercise): string {
  const sets = normalSets(exercise);
  const quantities = sets.map((set) =>
    quantityText(set)
      .replace(/ reps$/, "")
      .replace(/^max reps$/, "max"),
  );
  if (quantities.every((quantity) => quantity === quantities[0])) return quantities[0] || "–";
  return quantities.map((quantity) => quantity || "–").join(" / ");
}

function chargeCell(exercise: Exercise, maxes: Record<string, number>): string {
  const ctx = { sport: "strength" as const, inRepeat: false, inRounds: false, maxes };
  const loads = normalSets(exercise).map((set) => setLoadText(set, exercise, ctx) ?? "");
  if (loads.every((load) => load === loads[0])) {
    return loads[0] || (exercise.loadMode === "bw" ? "Poids du corps" : "–");
  }
  return loads.map((load) => load || "–").join(" / ");
}

function restCell({ exercise, group }: Found): string {
  if (exercise.restSec) return formatDuration(exercise.restSec);
  if (group?.restSec) {
    const last = exercisesOf(group.items).at(-1)?.exercise;
    if (last?.id === exercise.id) return formatDuration(group.restSec);
  }
  return "–";
}

// « 70 % · 60 kg » (avec le max du sportif), « 70 % » sans.
function weekCharge(exercise: Exercise, maxes: Record<string, number>): string {
  const set = normalSets(exercise).find((candidate) => candidate.pct !== undefined);
  if (!set || set.pct === undefined) return "–";
  const max = exercise.exerciseId ? maxes[exercise.exerciseId] : undefined;
  const kg = set.kg ?? (max ? kgFromPercent(max, set.pct) : undefined);
  // Espaces insécables : la cellule se coupe au « · », jamais entre un nombre et son unité.
  return `${nf(set.pct)}${NBSP}%${kg !== undefined ? ` · ${nf(kg)}${NBSP}kg` : ""}`;
}

const sameExercise = (a: Exercise, b: Exercise) =>
  a.exerciseId && b.exerciseId ? a.exerciseId === b.exerciseId : a.name === b.name;

function forceFiche(
  meta: FicheMeta,
  source: FicheContentSource,
  format: "phone" | "a4",
  maxes: Record<string, number>,
): Pick<BookFiche, "lead" | "blocks"> {
  const occurrences = source.weeks.flatMap((week) =>
    week.sessions
      .filter((session) => isForceOf(session, meta.key))
      .map((session) => ({ week, session })),
  );
  const first = occurrences[0];
  if (!first) return { lead: null, blocks: [] };
  const found = exercisesOf(first.session.content.items);
  const blocks: FicheBlock[] = [
    { kind: "kicker", text: `Exercices (semaine ${first.week.index})` },
    {
      kind: "table",
      head: ["Exercice", "Séries", "Reps", "Charge", "Repos"],
      rows: found.map(({ exercise, group }) => [
        { text: exercise.name, strong: true, ...(group ? { sub: groupText(group).title } : {}) },
        {
          text: String(
            group && (group.format === "superset" || group.format === "circuit")
              ? (group.times ?? 1)
              : normalSets(exercise).length,
          ),
        },
        { text: repsCell(exercise) },
        { text: chargeCell(exercise, maxes) },
        { text: restCell({ exercise, group }) },
      ]),
    },
  ];
  const pct = found
    .filter(({ exercise }) => exercise.loadMode === "pct")
    .map((item) => item.exercise);
  if (pct.length > 0) {
    const perWeek = source.weeks.map((week) => {
      const session = week.sessions.find((candidate) => isForceOf(candidate, meta.key));
      const exercises = session
        ? exercisesOf(session.content.items).map((item) => item.exercise)
        : [];
      return {
        week,
        cells: pct.map((exercise) => {
          const match = exercises.find((candidate) => sameExercise(candidate, exercise));
          return match ? weekCharge(match, maxes) : "–";
        }),
      };
    });
    blocks.push({
      kind: "kicker",
      text: `Charges semaine par semaine${source.athleteName ? "" : " (en % du max)"}`,
    });
    if (format === "a4") {
      // Une colonne par semaine ; au-delà de 8 semaines, le tableau se coupe en morceaux égaux
      // (relecture finale de la tranche 6, I4 : 16 semaines en un seul tableau étaient illisibles).
      for (const part of evenChunks(perWeek, A4_WEEKS_PER_TABLE)) {
        blocks.push({
          kind: "table",
          head: ["", ...part.map((row) => `S${row.week.index}`)],
          rows: pct.map((exercise, i) => [
            { text: exercise.name, strong: true },
            ...part.map((row) => ({ text: row.cells[i] ?? "–" })),
          ]),
        });
      }
    } else {
      blocks.push({
        kind: "table",
        head: ["Semaine", ...pct.map((exercise) => exercise.name)],
        rows: perWeek.map((row) => [
          { text: `S${row.week.index}${row.week.light ? " (allégée)" : ""}`, strong: true },
          ...row.cells.map((text) => ({ text })),
        ]),
      });
    }
  }
  return {
    lead: `Musculation · ${blocksHeadline({ content: first.session.content, durationMinutes: first.session.durationMinutes })}`,
    blocks,
  };
}

// Au plus 8 semaines par tableau A4 des charges (lisible même en demi-largeur, quand la fiche est à
// côté d'une autre) ; les morceaux ont la même taille (12 -> 6 + 6, 9 -> 5 + 4).
const A4_WEEKS_PER_TABLE = 8;
function evenChunks<T>(items: readonly T[], max: number): T[][] {
  const count = Math.max(1, Math.ceil(items.length / max));
  const size = Math.ceil(items.length / count);
  return Array.from({ length: count }, (_, i) => items.slice(i * size, (i + 1) * size)).filter(
    (part) => part.length > 0,
  );
}

// --- Hyrox ----------------------------------------------------------------------
// Les traîneaux se poussent et se tirent en 4 longueurs de 12,5 m (50 m du règlement).
const SLED_LENGTHS = 4;

function hyroxFiche(source: FicheContentSource): Pick<BookFiche, "lead" | "blocks"> {
  const forced = source.weeks
    .flatMap((week) => week.sessions)
    .find(
      (session) =>
        session.content.sport === "hyrox" &&
        session.content.hyroxDivision &&
        written(session.content),
    );
  // La catégorie figée avec les repères est celle des charges des cartes (relecture finale de la
  // tranche 6, I1) ; une version plus ancienne n'a que celle de l'objectif.
  const known = source.reperes?.hyroxDivision ?? source.hyroxDivision;
  const division: HyroxDivision = forced?.content.hyroxDivision ?? known ?? "women_open";
  const sex = source.reperes?.sex ?? null;
  const origin = forced ? `, fixée dans ${quoted(forced.title)}` : known ? "" : " (par défaut)";
  const rows = HYROX_STATIONS.map((station): FicheCell[] => {
    const rule = HYROX_STATION_RULES[station];
    const sled = station === "sled_push" || station === "sled_pull";
    const volume = rule.reps
      ? `${rule.reps} répétitions`
      : sled && rule.meters
        ? `${SLED_LENGTHS} × ${formatDistance(rule.meters / SLED_LENGTHS)}`
        : formatDistance(rule.meters ?? 0);
    const kg = officialLoadKg(station, division, sex);
    const load =
      kg === null ? "–" : station === "farmers_carry" ? `2 × ${nf(kg)} kg` : `${nf(kg)} kg`;
    return [{ text: hyroxStationLabels[station], strong: true }, { text: volume }, { text: load }];
  });
  const vma = source.reperes?.vmaKmh;
  return {
    lead: `Stations dans l'ordre de la course · catégorie ${hyroxDivisionLabels[division]}${origin}`,
    blocks: [
      { kind: "table", head: ["Station", "Volume", "Charge"], rows },
      { kind: "kicker", text: "Courses" },
      {
        kind: "para",
        lines: [
          `8 × 1 km, à l'allure Hyrox (86 % VMA${vma ? `, ≈ ${formatPace(paceAtPercent(vma, 86))} /km` : ""}).`,
        ],
      },
      {
        kind: "tip",
        text: forced
          ? "Charges fixées dans la séance : elles ne changent pas avec la catégorie du sportif."
          : "Les charges suivent la catégorie du sportif : elles changent toutes seules s'il passe en Pro.",
      },
    ],
  };
}

// --- Repères ----------------------------------------------------------------------
export const NO_ATHLETE_RULES =
  "Modèle sans sportif : les séances gardent leurs règles (90 % VMA, zone 2, 70 % du max). Les allures, les watts et les charges s'écrivent ici dès qu'un sportif reçoit le programme.";

const RUN_ZONES: [string, number][] = [
  ["Zone 1", 62],
  ["Zone 2", 70],
  ["Zone 3", 82],
  ["Allure Hyrox", 86],
  ["Seuil (zone 4)", 88],
  ["90 % VMA", 90],
  ["VMA", 100],
];
const BIKE_ZONES: [string, number][] = [
  ["Zone 1", 50],
  ["Zone 2", 65],
  ["Zone 3", 83],
  ["90 % FTP", 90],
  ["Zone 4", 98],
];

function reperesFiche(source: FicheContentSource): Pick<BookFiche, "lead" | "blocks"> {
  const reperes = source.reperes;
  const name = source.athleteName;
  if (!name) return { lead: NO_ATHLETE_RULES, blocks: [] };
  if (!reperes) {
    return {
      lead: `Les repères ${of(name)} n'ont pas été gardés avec cette version : chaque séance donne déjà ses allures, ses watts et ses charges.`,
      blocks: [],
    };
  }
  const blocks: FicheBlock[] = [];
  if (reperes.vmaKmh) {
    const vma = reperes.vmaKmh;
    blocks.push({ kind: "kicker", text: `Course · VMA ${nf(vma)} km/h` });
    blocks.push({
      kind: "table",
      head: ["Repère", "Règle", "Allure"],
      rows: RUN_ZONES.map(([label, pct]) => [
        { text: label, strong: true },
        { text: `${pct} % VMA` },
        { text: `${formatPace(paceAtPercent(vma, pct))} /km`, strong: true },
      ]),
    });
  }
  if (reperes.ftpWatts) {
    const ftp = reperes.ftpWatts;
    blocks.push({ kind: "kicker", text: `Vélo · FTP ${nf(ftp)} W` });
    blocks.push({
      kind: "table",
      head: ["Repère", "Règle", "Watts"],
      rows: BIKE_ZONES.map(([label, pct]) => [
        { text: label, strong: true },
        { text: `${pct} % FTP` },
        { text: `${Math.round((ftp * pct) / 100 / 5) * 5} W`, strong: true },
      ]),
    });
  }
  if (reperes.maxes.length > 0) {
    blocks.push({ kind: "kicker", text: "Musculation · maximums" });
    blocks.push({
      kind: "table",
      head: ["Exercice", "Max", "60 · 70 · 80 %"],
      rows: reperes.maxes.map((max) => [
        { text: max.name, strong: true },
        { text: `${nf(max.kg)} kg` },
        {
          text: `${[60, 70, 80].map((pct) => nf(Math.round((max.kg * pct) / 100 / 2.5) * 2.5)).join(" · ")} kg`,
        },
      ]),
    });
  }
  const when = source.version !== null ? "telles que publiées" : "d'après son profil";
  return {
    lead:
      blocks.length > 0
        ? `Les valeurs ${of(name)}, ${when}.`
        : `Pas encore de VMA, de FTP ni de maximum dans le profil ${of(name)} : les séances gardent leurs règles (90 % VMA, zone 2, 70 % du max).`,
    blocks,
  };
}

// --- Abréviations ----------------------------------------------------------------------
// Les séances, et les fiches du coach allumées : tout ce que le coach écrit dans le PDF.
function lexiconTexts(source: FicheSource): string[] {
  const mine = source.fiches.mine
    .filter((fiche) => fiche.on)
    .flatMap((fiche) => [fiche.title, fiche.text]);
  return [...programTexts(source.weeks), ...mine];
}

function lexiconFiche(source: FicheSource): Pick<BookFiche, "lead" | "blocks"> {
  return {
    lead: "Les abréviations et les mots techniques de ce programme, expliqués.",
    blocks: [
      {
        kind: "table",
        head: ["Abréviation", "Ce que ça veut dire"],
        grow: [1, 3.2],
        rows: glossaryFor(lexiconTexts(source)).map((entry) => [
          { text: entry.term, strong: true },
          { text: entry.meaning },
        ]),
      },
    ],
  };
}

// --- Le contenu d'une fiche -----------------------------------------------------------
export function ficheContent(
  meta: FicheMeta,
  source: FicheContentSource,
  format: "phone" | "a4",
): BookFiche {
  const maxes = Object.fromEntries(
    (source.reperes?.maxes ?? []).map((max) => [max.exerciseId, max.kg]),
  );
  const anchor = `fiche-${meta.key}`;
  switch (meta.kind) {
    case "force":
      return { ...meta, anchor, ...forceFiche(meta, source, format, maxes) };
    case "hyrox":
      return { ...meta, anchor, ...hyroxFiche(source) };
    case "reperes":
      return { ...meta, anchor, ...reperesFiche(source) };
    case "lexique":
      return { ...meta, anchor, ...lexiconFiche(source) };
    case "mine": {
      const id = meta.key.slice("mine-".length);
      const text = source.fiches.mine.find((fiche) => fiche.id === id)?.text ?? "";
      return { ...meta, anchor, lead: null, blocks: ficheParagraphs(text) };
    }
  }
}
