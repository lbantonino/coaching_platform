import { baseContext, ENVELOPE, innerContext, type ShortLine } from "./blocks/cards";
import type { ReadSession } from "./blocks/from-v2";
import {
  disciplineOfSport,
  eachBlock,
  type Block,
  type BlockSet,
  type Exercise,
  type Group as BlockGroup,
  type SessionContentV3,
  type Step,
} from "./blocks/schema";
import {
  abbreviate,
  exerciseText,
  formatDistance,
  groupText,
  shortParts,
  stepLoadText,
  stepName,
  stepText,
  type LinePart,
  type TextContext,
} from "./blocks/text";
import { programKindLabel, type Discipline } from "./discipline";
import { formatPaceRange, paceToSpeedKmh } from "./pace";
import {
  WEEKDAYS,
  ficheKey,
  hasFiche,
  pdfDayMonth,
  type PdfNav,
  type PdfProgramInput,
  type PdfSessionInput,
  type PdfWeekInput,
} from "./pdf-agenda";
import { formatClock, formatKg, formatMinutes, formatSeconds } from "./session-view";

// PDF 2 « Fiches et repères » (handoff 12_PDF_SYSTEM, maquettes PDF-08, PDF-02, PDF-06, PDF-07) :
// le détail des séances que l'agenda renvoie ici, et les allures du programme. Tiré de la VERSION
// PUBLIÉE. Fonctions pures, testées par Vitest ; le document React-PDF ne fait que mettre en page.
//
// - Musculation : une fiche par séance (même nom d'une semaine à l'autre) : échauffement, tableau des
//   exercices (séries, répétitions, charge, repos, commentaire ; plus de RIR), le superset et l'EMOM
//   dans un CADRE à leur place comme leur carte dans l'app (A1/A2, tours, repos en bas ; décisions
//   d'Antonino du 16/11), retour au calme, conseil, puis les CHARGES SEMAINE PAR SEMAINE (10/11).
// - Hyrox : un « workload » par séance trop longue pour une carte : une carte par semaine, ses blocs
//   numérotés (Échauffement, 3 tours, AMRAP 20 min…).
// - Allures : celles figées dans les séances (course en min/km, ergomètres en min/500 m), avec la
//   vitesse et les séances qui les utilisent.
// - Une fiche trop longue continue sur la page suivante, « Nom (suite) », même barre ‹ ›.

const PAGE_AVAILABLE = 600; // place sous le titre de la page (≈ 628 px), avec une marge de sécurité
const GAP = 12;

export type FicheTone = "strength" | "hyrox" | "paces";

export type FicheTableRow =
  | {
      kind: "exercise";
      name: string;
      sets: string;
      reps: string;
      // « 40 kg », « 40-45 kg », « 70 % du max », « — » (16/11 : comme la carte de l'app).
      load: string;
      rest: string;
      comment: string;
    }
  | { kind: "span"; name: string; text: string };

// Un exercice dans le cadre d'un superset (A1, A2…) ou d'un EMOM (sans lettre).
export type FicheGroupRow = {
  tag: string | null;
  name: string;
  reps: string;
  load: string;
  comment: string;
};

// Un bloc numéroté d'un workload : son titre, puis ses lignes courtes (celles des cartes de l'agenda).
export type FicheBlock = { n: number; title: string; lines: ShortLine[] };

export type PaceRow = { label: string; pace: string; speed: string; usedFor: string };

export type FicheSection =
  | { kind: "text"; label: string; text: string }
  | { kind: "table"; title: string; rows: FicheTableRow[] }
  // Superset ou EMOM : « Superset » · « 3 tours », ses exercices, « Repos 1:30 après chaque tour ».
  | { kind: "group"; title: string; aside: string; footer: string | null; rows: FicheGroupRow[] }
  | { kind: "charges"; title: string; columns: string[]; rows: { week: string; cells: string[] }[] }
  | { kind: "blocks"; blocks: FicheBlock[] }
  | {
      kind: "workload";
      week: string;
      date: string;
      title: string;
      tag: string;
      current: boolean;
      blocks: FicheBlock[];
    }
  | { kind: "paces"; rows: PaceRow[] }
  | { kind: "tip"; label: string; text: string };

type PageBase = { anchor: string; nav: PdfNav; bookmark: string; pageNumber: number };
export type FichesTocRow = {
  // Séance de la fiche (« strength:Force bas du corps », voir ficheKey) ; null pour les allures.
  key: string | null;
  title: string;
  subtitle: string;
  page: number;
  tone: FicheTone;
  anchor: string;
};
export type FichesTocPage = PageBase & {
  kind: "toc";
  title: string;
  subtitle: string;
  rows: FichesTocRow[];
  note: string;
};
export type FichePage = PageBase & {
  kind: "fiche";
  tone: FicheTone;
  kicker: string;
  title: string;
  subtitle: string;
  sections: FicheSection[];
};
export type FichesPdf = {
  documentTitle: string;
  fileName: string;
  headerTitle: string;
  headerSubtitle: string;
  footer: string;
  pages: (FichesTocPage | FichePage)[];
};

// ---------------------------------------------------------------------------
// Regroupement : une fiche par séance (discipline + nom), dans l'ordre du programme.
// ---------------------------------------------------------------------------
type Occurrence = { week: PdfWeekInput; session: PdfSessionInput };
type Group = { key: string; discipline: Discipline; title: string; occurrences: Occurrence[] };

function ficheGroups(weeks: PdfWeekInput[]): Group[] {
  const groups = new Map<string, Group>();
  for (const week of weeks) {
    for (const session of week.sessions) {
      if (!hasFiche(session.session.content)) continue;
      const discipline = disciplineOfSport(session.session.content.sport);
      const key = ficheKey(session.session);
      const group = groups.get(key) ?? {
        key,
        discipline,
        title: session.session.title,
        occurrences: [],
      };
      group.occurrences.push({ week, session });
      groups.set(key, group);
    }
  }
  const order: Discipline[] = ["strength", "hyrox", "running", "hybrid"];
  return [...groups.values()].sort(
    (a, b) => order.indexOf(a.discipline) - order.indexOf(b.discipline),
  );
}

// « Toutes les semaines », « Semaines impaires », « Semaines 1 à 8 », « Semaine 11 », « Semaines 2, 5, 9 ».
export function weeksText(indexes: number[], weeksCount: number): string {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b);
  if (sorted.length === 1) return `Semaine ${sorted[0]}`;
  if (sorted.length === weeksCount) return "Toutes les semaines";
  const odd = Array.from({ length: Math.ceil(weeksCount / 2) }, (_, i) => 2 * i + 1);
  const even = Array.from({ length: Math.floor(weeksCount / 2) }, (_, i) => 2 * i + 2);
  const same = (list: number[]) =>
    list.length === sorted.length && list.every((value, i) => value === sorted[i]);
  if (weeksCount > 2 && same(odd)) return "Semaines impaires";
  if (weeksCount > 2 && same(even)) return "Semaines paires";
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  if (last - first + 1 === sorted.length) return `Semaines ${first} à ${last}`;
  return `Semaines ${sorted.join(", ")}`;
}

const weekdayLower: Record<string, string> = {
  mon: "lundi",
  tue: "mardi",
  wed: "mercredi",
  thu: "jeudi",
  fri: "vendredi",
  sat: "samedi",
  sun: "dimanche",
};

// Jour de la séance, s'il est le même chaque semaine : « mercredi », « mardi avec le coach ».
function dayText(occurrences: Occurrence[]): string | null {
  const days = new Set(occurrences.map((o) => o.session.day));
  const [day] = [...days];
  if (days.size !== 1 || !day) return null;
  const coach = occurrences.every((o) => o.session.coachDate !== null);
  return `${weekdayLower[day]}${coach ? " avec le coach" : ""}`;
}

function durationText(occurrences: Occurrence[]): string {
  const minutes = occurrences.map((o) => o.session.session.durationMinutes);
  const min = Math.min(...minutes);
  const max = Math.max(...minutes);
  return min === max ? `≈ ${formatMinutes(min * 60)}` : `≈ ${min}–${max} min`;
}

// Date de la séance dans sa semaine (jour fixé ou rendez-vous du coach), sinon le lundi.
function sessionDate(week: PdfWeekInput, session: PdfSessionInput): string {
  if (session.coachDate) return session.coachDate;
  const offset = session.day ? WEEKDAYS.indexOf(session.day) : 0;
  const date = new Date(`${week.monday}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Blocs numérotés (workload Hyrox)
// ---------------------------------------------------------------------------
const tours = (n: number) => `${n} tour${n > 1 ? "s" : ""}`;
const written = (text: string): ShortLine => ({
  parts: [{ text, tone: "plain" }],
  exercise: false,
});

// « Circuit · 3 tours », « EMOM · 12 min », « Simulation · For time · limite 1 h » ; « 5 tours ».
function groupTitle(group: BlockGroup): string {
  if (group.format === "repeat") {
    const times = tours(group.times ?? 1);
    return group.title ? `${group.title} · ${times}` : times;
  }
  const text = groupText(group);
  return [text.title, text.badge].filter(Boolean).join(" · ");
}

// Les lignes d'un bloc : celles des cartes de l'agenda (étape, exercice), le texte tel qu'écrit, puis
// les réglages du groupe (« chaque minute », « Repos 1 min 30 / tour »).
function linesOf(blocks: Block[], ctx: TextContext): ShortLine[] {
  return blocks.flatMap((block): ShortLine[] => {
    if (block.t === "text")
      return [...(block.title ? [block.title] : []), ...block.lines].map(written);
    if (block.t === "group") {
      return [
        { parts: [{ text: groupTitle(block), tone: "strong" }], exercise: true },
        ...groupLines(block, ctx),
      ];
    }
    return [detailLine(block, ctx)];
  });
}

// La ligne courte des cartes, plus ce que la fiche est seule à imprimer : la charge, le temps cible,
// la consigne (« Sled push 50 m · 102 kg », « Wall balls 20 · 6 kg »).
function detailLine(block: Step | Exercise, ctx: TextContext): ShortLine {
  if (block.t === "exercise") {
    const text = exerciseText(block, ctx);
    const parts: LinePart[] = [{ text: abbreviate(text.name), tone: "strong" }];
    if (text.lines.length > 0) parts.push({ text: ` ${text.lines.join(" · ")}`, tone: "plain" });
    if (text.sub.length > 0) parts.push({ text: ` · ${text.sub.join(" · ")}`, tone: "soft" });
    return { parts, exercise: true };
  }
  const resting = block.role === "recovery" || block.role === "rest";
  const load = stepLoadText(block, ctx);
  const { sub } = stepText(block, ctx);
  const parts: LinePart[] = [
    ...shortParts(block, ctx),
    ...(load ? [{ text: ` · ${load}`, tone: "plain" as const }] : []),
    ...(sub.length > 0 ? [{ text: ` · ${sub.join(" · ")}`, tone: "soft" as const }] : []),
  ];
  return { parts, exercise: !resting };
}

function groupLines(group: BlockGroup, ctx: TextContext): ShortLine[] {
  const text = groupText(group);
  return [
    ...linesOf(group.items, innerContext(ctx, group)),
    ...(text.sub ? [written(text.sub)] : []),
    ...(text.rest ? [written(`Repos ${text.rest}`)] : []),
  ];
}

// Un bloc par bloc du premier niveau (l'objectif et le conseil n'en sont pas). Un texte titré suivi
// d'étapes ou d'exercices seuls (bloc simple de la v2 : « Échauffement », puis sa course) les garde
// sous son titre.
export function ficheBlocks(content: SessionContentV3): FicheBlock[] {
  const ctx = baseContext(content);
  const blocks: { title: string; lines: ShortLine[]; heading: boolean }[] = [];
  for (const block of content.items) {
    if (block.t === "text" && ENVELOPE.has(block.id)) continue;
    const last = blocks.at(-1);
    if (block.t === "text") {
      blocks.push({
        title: block.title ?? "Notes",
        lines: block.lines.map(written),
        heading: block.title !== undefined,
      });
    } else if (block.t === "group") {
      blocks.push({ title: groupTitle(block), lines: groupLines(block, ctx), heading: false });
    } else if (last?.heading) {
      last.lines.push(...linesOf([block], ctx));
    } else {
      const name = block.t === "step" ? stepName(block, ctx.sport) : block.name;
      blocks.push({ title: name, lines: linesOf([block], ctx), heading: false });
    }
  }
  return blocks.map((block, i) => ({ n: i + 1, title: block.title, lines: block.lines }));
}

// ---------------------------------------------------------------------------
// Musculation
// ---------------------------------------------------------------------------
// « 6 », « 8-10 », « 30 s », « max », « 200 m » : la quantité d'une série.
function amountText(set: BlockSet): string {
  if (set.toFailure) return "max";
  if (set.seconds !== undefined) {
    return set.secondsMax !== undefined && set.secondsMax !== set.seconds
      ? `${set.seconds}-${set.secondsMax} s`
      : `${set.seconds} s`;
  }
  if (set.repsMin !== undefined) {
    return set.repsMax !== undefined && set.repsMax !== set.repsMin
      ? `${set.repsMin}-${set.repsMax}`
      : `${set.repsMin}`;
  }
  return set.meters !== undefined ? formatDistance(set.meters) : "—";
}

const workSets = (exercise: Exercise) => {
  const work = exercise.sets.filter((set) => set.type === "normal");
  return work.length > 0 ? work : exercise.sets;
};

const repsOf = (exercise: Exercise) => {
  const sets = workSets(exercise);
  // Un exercice tenu se lit en secondes (« 30 s », D-166).
  const reps = sets.map(amountText);
  return { count: sets.length, reps: new Set(reps).size === 1 ? reps[0]! : reps.join("-") };
};

// Tenu en secondes ou en mètres : l'unité est déjà écrite, pas de « répét. ».
const countsReps = (exercise: Exercise) =>
  workSets(exercise).every((set) => set.seconds === undefined && set.meters === undefined);

const restText = (seconds?: number) =>
  seconds ? formatSeconds(seconds).replace(/^(\d+:\d{2}) min$/, "$1") : "—";

// Le tempo et la consigne du coach ; plus de RIR (16/11 : l'app ne l'affiche plus, personne ne le
// comprenait).
function commentOf(exercise: Exercise): string {
  return (
    [exercise.tempo ? `tempo ${exercise.tempo}` : null, exercise.note ?? null]
      .filter(Boolean)
      .join(" · ") || "—"
  );
}

// Charge d'un exercice : « 40 kg », « 40-45 kg », « 70 % du max » (sans max connu), « — » sans charge.
// Une montée en % s'écrit en plage comme les kg (« 70-80 % du max ») ; `short` : « 70-80 % » (tableau des
// charges semaine par semaine, dont le titre dit « en % du max » : relecture du 16/11).
export function loadText(exercise: Exercise, { short = false } = {}): string {
  const work = exercise.sets.filter((set) => set.type === "normal");
  const kgs = work.map((set) => set.kg).filter((kg): kg is number => kg !== undefined && kg > 0);
  if (kgs.length > 0) {
    const min = Math.min(...kgs);
    const max = Math.max(...kgs);
    return min === max ? formatKg(min) : `${String(min).replace(".", ",")}-${formatKg(max)}`;
  }
  const pcts = work.map((set) => set.pct).filter((pct): pct is number => pct !== undefined);
  if (pcts.length === 0) return "—";
  const min = Math.min(...pcts);
  const max = Math.max(...pcts);
  return `${min === max ? min : `${min}-${max}`} %${short ? "" : " du max"}`;
}

type Entry = { exercise: Exercise; scheme: string };

// Les exercices d'une séance dans l'ordre, avec leur schéma (« 4 × 6 » seul, « 10 » dans un groupe).
function entries(content: SessionContentV3): Entry[] {
  const found: Entry[] = [];
  eachBlock(content.items, (block, depth) => {
    if (block.t !== "exercise") return;
    const { count, reps } = repsOf(block);
    found.push({ exercise: block, scheme: depth === 0 ? `${count} × ${reps}` : reps });
  });
  return found;
}

// Un cadre n'a pas d'en-tête de colonnes : l'unité est écrite (« 12 répét. », un exercice tenu « 30 s »).
const groupRow = (exercise: Exercise, tag: string | null): FicheGroupRow => ({
  tag,
  name: exercise.name,
  reps: countsReps(exercise) ? `${repsOf(exercise).reps} répét.` : repsOf(exercise).reps,
  load: loadText(exercise),
  comment: commentOf(exercise),
});

// Une ligne de texte du tableau : un bloc écrit, une étape ou un groupe qui n'est ni un superset ni un
// EMOM (« Gainage » : « 4 tours : Planche 45 s · Dead bug 10 »).
function spanRow(
  block: Step | BlockGroup | Extract<Block, { t: "text" }>,
  ctx: TextContext,
): FicheTableRow {
  if (block.t === "text") {
    return { kind: "span", name: block.title ?? "", text: block.lines.join(" · ") || "—" };
  }
  if (block.t === "step") {
    return {
      kind: "span",
      name: stepName(block, ctx.sport),
      text: linesText(linesOf([block], ctx)),
    };
  }
  const inner = linesText(groupLines(block, ctx));
  // Un texte répété (v2) : « 4 tours : … », sous le titre du bloc.
  if (block.format === "repeat") {
    return { kind: "span", name: block.title ?? "", text: `${tours(block.times ?? 1)} : ${inner}` };
  }
  return { kind: "span", name: groupTitle(block), text: inner || "—" };
}

const linesText = (lines: ShortLine[]) =>
  lines
    .map((line) =>
      line.parts
        .map((part) => part.text)
        .join("")
        .trim(),
    )
    .join(" · ");

// Le corps d'une fiche de musculation, DANS L'ORDRE de la séance : les exercices seuls (et les blocs
// de texte) dans un tableau, chaque superset et chaque EMOM dans son cadre ; un tableau reprend après.
// L'échauffement, le retour au calme et le conseil (blocs texte de la v2) ont leur encadré.
function strengthBody(content: SessionContentV3): FicheSection[] {
  const ctx = baseContext(content);
  const sections: FicheSection[] = [];
  let rows: FicheTableRow[] = [];
  let superset = 0;
  const flush = () => {
    if (rows.length > 0) sections.push({ kind: "table", title: "Musculation", rows });
    rows = [];
  };
  for (const block of content.items) {
    if (block.t === "exercise") {
      const { count, reps } = repsOf(block);
      rows.push({
        kind: "exercise",
        name: block.name,
        sets: String(count),
        reps,
        load: loadText(block),
        rest: restText(block.restSec),
        comment: commentOf(block),
      });
    } else if (block.t === "group" && block.format === "superset") {
      flush();
      const letter = String.fromCharCode(65 + superset++);
      const exercises = block.items.filter((inner): inner is Exercise => inner.t === "exercise");
      sections.push({
        kind: "group",
        title: groupText(block).title,
        aside: tours(block.times ?? 1),
        // Comme la carte de l'app : « Repos 1:30 », « Repos 0:45 » (formatClock).
        footer: block.restSec ? `Repos ${formatClock(block.restSec)} après chaque tour` : null,
        rows: exercises.map((exercise, i) => groupRow(exercise, `${letter}${i + 1}`)),
      });
    } else if (block.t === "group" && block.format === "emom") {
      flush();
      const exercises = block.items.filter((inner): inner is Exercise => inner.t === "exercise");
      sections.push({
        kind: "group",
        title: "EMOM",
        aside: block.minutes ? `${block.minutes} min` : groupText(block).badge,
        footer: block.workSec
          ? `Chaque minute : ${block.workSec} s de travail, puis repos`
          : "Chaque minute, au début de la minute",
        rows: exercises.map((exercise) => groupRow(exercise, null)),
      });
    } else if (block.t === "text" && block.id === "objective") {
      continue;
    } else if (block.t === "text" && (block.id === "warmup" || block.id === "cooldown")) {
      flush();
      sections.push({
        kind: "text",
        label: block.id === "warmup" ? "Échauffement" : "Retour au calme",
        text: block.lines.join(" · "),
      });
    } else if (block.t === "text" && block.id === "tip") {
      flush();
      sections.push({ kind: "tip", label: "Conseil", text: block.lines.join(" · ") });
    } else {
      rows.push(spanRow(block, ctx));
    }
  }
  flush();
  return sections;
}

const MAX_CHARGE_COLUMNS = 6;

// Charges semaine par semaine : une ligne par semaine, une colonne par exercice (nom court). Un
// schéma différent de celui de la fiche s'écrit devant la charge (« 3 × 6 · 40 kg », semaine allégée).
function chargesSections(occurrences: Occurrence[], base: Entry[]): FicheSection[] {
  const rows = occurrences.map(({ week, session }) => {
    const own = entries(session.session.content);
    return {
      week: `Semaine ${week.index} · ${pdfDayMonth(sessionDate(week, session))}`,
      cells: base.map((entry, i) => {
        const match = own[i]?.exercise.name === entry.exercise.name ? own[i] : undefined;
        const found =
          match ?? own.find((candidate) => candidate.exercise.name === entry.exercise.name);
        if (!found) return "—";
        const load = loadText(found.exercise, { short: true });
        return found.scheme !== entry.scheme ? `${found.scheme} · ${load}` : load;
      }),
    };
  });
  // Aucune charge nulle part (poids du corps) : pas de tableau.
  if (rows.every((row) => row.cells.every((cell) => cell === "—"))) return [];
  const sections: FicheSection[] = [];
  // Des charges en % (max du sportif inconnu) : « % du max » une fois, dans le titre.
  const percent = rows.some((row) => row.cells.some((cell) => cell.includes("%")));
  for (let start = 0; start < base.length; start += MAX_CHARGE_COLUMNS) {
    sections.push({
      kind: "charges",
      title: `Charges semaine par semaine${percent ? " (en % du max)" : ""}`,
      columns: base
        .slice(start, start + MAX_CHARGE_COLUMNS)
        .map((entry) => abbreviate(entry.exercise.name)),
      rows: rows.map((row) => ({
        week: row.week,
        cells: row.cells.slice(start, start + MAX_CHARGE_COLUMNS),
      })),
    });
  }
  return sections;
}

// Le conseil du coach se lit avant les charges ; le superset s'explique par son cadre (16/11).
function strengthSections(group: Group): FicheSection[] {
  const { content } = group.occurrences[0]!.session.session;
  const body = strengthBody(content);
  const tip = body.filter((section) => section.kind === "tip");
  return [
    ...body.filter((section) => section.kind !== "tip"),
    ...tip,
    ...chargesSections(group.occurrences, entries(content)),
  ];
}

// ---------------------------------------------------------------------------
// Workload Hyrox
// ---------------------------------------------------------------------------
function workloadSections(group: Group, today: string): FicheSection[] {
  return group.occurrences.map(({ week, session }) => {
    const current = today >= week.monday && today <= week.sunday;
    return {
      kind: "workload",
      week: `Semaine ${week.index}`,
      date: pdfDayMonth(sessionDate(week, session)),
      title: session.headline,
      tag: current ? "cette semaine" : today > week.sunday ? "passée" : "à venir",
      current,
      blocks: ficheBlocks(session.session.content),
    };
  });
}

// ---------------------------------------------------------------------------
// Allures
// ---------------------------------------------------------------------------
const speed = (secPerKm: number) => String(paceToSpeedKmh(secPerKm)).replace(".", ",");

type PaceEntry = { label: string; sort: number; pace: string; speed: string; used: Set<string> };

export function paceRows(sessions: ReadSession[]): PaceRow[] {
  const found = new Map<string, PaceEntry>();
  const add = (key: string, entry: Omit<PaceEntry, "used">, title: string) => {
    const current = found.get(key) ?? { ...entry, used: new Set<string>() };
    current.used.add(title);
    found.set(key, current);
  };
  for (const { content, title } of sessions) {
    eachBlock(content.items, (block) => {
      if (block.t !== "step" || !block.target) return;
      const { target } = block;
      if (target.type === "pace") {
        const { fromSecPerKm: from, toSecPerKm: to } = target;
        add(
          `run:${from}:${to}`,
          {
            // La course d'une séance Hyrox garde son nom, « Run Hyrox ».
            label:
              content.sport === "hyrox" && !block.name
                ? "Run Hyrox"
                : stepName(block, content.sport),
            sort: to,
            // L'unité dans la colonne, comme l'app (« 5:00 – 5:10 /km », 16/11).
            pace: `${formatPaceRange(from, to).replace("–", " – ")} /km`,
            speed: from === to ? `${speed(from)} km/h` : `${speed(to)} – ${speed(from)} km/h`,
          },
          title,
        );
      }
      if (target.type === "pace500") {
        const label = stepName(block, content.sport);
        add(
          `erg:${label}:${target.fromSec}:${target.toSec}`,
          {
            label,
            // Après les allures de course, du plus lent au plus rapide.
            sort: -1000 + target.toSec,
            pace: `${formatPaceRange(target.fromSec, target.toSec).replace("–", " – ")} /500 m`,
            speed: "—",
          },
          title,
        );
      }
    });
  }
  return [...found.values()]
    .sort((a, b) => b.sort - a.sort)
    .map((entry) => ({
      label: entry.label,
      pace: entry.pace,
      speed: entry.speed,
      usedFor: [...entry.used].join(", "),
    }));
}

// ---------------------------------------------------------------------------
// Mise en pages : une fiche trop longue continue sur la page suivante (« (suite) »).
// ---------------------------------------------------------------------------
const lines = (text: string, perLine: number) => Math.max(1, Math.ceil(text.length / perLine));

// Hauteurs en px de maquette, calées sur le rendu réel (mesures dans les PDF d'Anaïs, 10/11) : un
// écart d'estimation pousse le pied de page sur une page de plus.
const BLOCK_PITCH = 11 * 1.3 + 1; // ligne d'un bloc de workload (interligne 1,3, écart 1)
const blocksHeight = (blocks: FicheBlock[]) =>
  12 +
  blocks.reduce((sum, block) => sum + BLOCK_PITCH * (1 + block.lines.length), 0) +
  4 * Math.max(0, blocks.length - 1);

// En-tête du tableau des charges : les noms d'exercice passent à la ligne dans leur colonne.
function chargesHeaderLines(columns: string[]): number {
  const width = 546 / (1.7 + columns.length) - 8;
  const perLine = Math.max(4, Math.floor(width / 7.3));
  return Math.max(1, ...columns.map((column) => lines(column, perLine)));
}

// Largeur des caractères de Plus Jakarta Sans Medium (millièmes d'em, mesurée sur la police des PDF) :
// le modèle sait ainsi quand une cellule étroite passe à la ligne (relecture du 16/11 : une page en trop
// décalait tous les numéros). Un caractère absent compte 0,65 em.
const GLYPHS: Record<string, number> = {
  " ": 173,
  "0": 724,
  "1": 382,
  "2": 599,
  "3": 610,
  "4": 638,
  "5": 616,
  "6": 599,
  "7": 548,
  "8": 629,
  "9": 599,
  ",": 299,
  ".": 317,
  "-": 532,
  "–": 597,
  "—": 927,
  "×": 624,
  "·": 317,
  "%": 998,
  "/": 455,
  ":": 317,
  a: 575,
  b: 669,
  c: 603,
  d: 669,
  e: 614,
  f: 397,
  g: 659,
  h: 580,
  i: 237,
  j: 237,
  k: 558,
  l: 237,
  m: 913,
  n: 580,
  o: 654,
  p: 669,
  q: 669,
  r: 350,
  s: 511,
  t: 396,
  u: 580,
  v: 533,
  w: 826,
  x: 511,
  y: 553,
  z: 460,
  é: 614,
  è: 614,
  à: 575,
};
const CELL_SIZE = 11;
const textWidth = (text: string) =>
  ([...text].reduce((sum, char) => sum + (GLYPHS[char] ?? 650), 0) * CELL_SIZE) / 1000;

// Nombre de lignes d'un texte dans une cellule de `width` px (coupure aux espaces).
export function cellLines(text: string, width: number): number {
  const space = textWidth(" ");
  let count = 1;
  let current = 0;
  for (const word of text.split(" ")) {
    const size = textWidth(word);
    if (current === 0) current = size;
    else if (current + space + size <= width) current += space + size;
    else {
      count += 1;
      current = size;
    }
  }
  return count;
}

// Largeurs de texte (px de la maquette) : un tableau fait 546 px à l'intérieur ; la colonne Charge
// ≈ 80 px ; une cellule du tableau des charges se partage ce qui reste après la colonne Semaine (1,7).
const LOAD_WIDTH = 80;
const chargeCellWidth = (columns: number) => (546 - 16 - 8 * columns) / (1.7 + columns);

export function sectionHeight(section: FicheSection): number {
  switch (section.kind) {
    case "text":
      return lines(`${section.label} — ${section.text}`, 92) * 18;
    case "tip":
      return 20 + lines(section.text, 76) * 16.8;
    case "table":
      return (
        28 +
        section.rows.reduce(
          (sum, row) =>
            sum +
            (row.kind === "span"
              ? 30 + 15 * (lines(row.text, 46) - 1)
              : 30 +
                15 *
                  (Math.max(
                    lines(row.name, 24),
                    lines(row.comment, 20),
                    cellLines(row.load, LOAD_WIDTH),
                  ) -
                    1)),
          0,
        )
      );
    case "group":
      // En-tête, une ligne par exercice (plus si le nom ou le commentaire passe à la ligne), le repos.
      return (
        12 +
        30 +
        section.rows.reduce(
          (sum, row) =>
            sum +
            30 +
            15 *
              (Math.max(
                lines(row.name, 24),
                lines(row.comment, 30),
                cellLines(row.load, LOAD_WIDTH),
              ) -
                1),
          0,
        ) +
        (section.footer ? 26 : 0)
      );
    case "charges": {
      // Une ligne par semaine, plus haute si une cellule passe à la ligne (« 3 × 6 · 47,5 kg » étroit).
      const width = chargeCellWidth(section.columns.length);
      return (
        24 +
        15 +
        12.5 * chargesHeaderLines(section.columns) +
        section.rows.reduce(
          (sum, row) =>
            sum + 24 + 15 * (Math.max(1, ...row.cells.map((cell) => cellLines(cell, width))) - 1),
          0,
        )
      );
    }
    case "blocks":
      return 2 + blocksHeight(section.blocks);
    case "workload":
      return 2 + 24 + blocksHeight(section.blocks);
    case "paces":
      return 28 + section.rows.reduce((sum, row) => sum + 17.5 + 15.5 * lines(row.usedFor, 24), 0);
  }
}

// Coupe un tableau trop long pour la place qui reste ; null s'il ne se coupe pas.
function splitSection(section: FicheSection, room: number): [FicheSection, FicheSection] | null {
  if (section.kind !== "table" && section.kind !== "charges" && section.kind !== "paces") {
    return null;
  }
  const rows = section.rows as unknown[];
  for (let keep = rows.length - 1; keep >= 1; keep--) {
    const head = { ...section, rows: rows.slice(0, keep) } as FicheSection;
    if (sectionHeight(head) <= room) {
      return [head, { ...section, rows: rows.slice(keep) } as FicheSection];
    }
  }
  return null;
}

export function paginate(sections: FicheSection[]): FicheSection[][] {
  const pages: FicheSection[][] = [];
  let page: FicheSection[] = [];
  let used = 0;
  const queue = [...sections];
  while (queue.length > 0) {
    const section = queue.shift()!;
    const height = sectionHeight(section);
    const gap = page.length > 0 ? GAP : 0;
    if (used + gap + height <= PAGE_AVAILABLE || page.length === 0) {
      // Une section seule plus haute qu'une page se coupe si elle le peut.
      if (page.length === 0 && height > PAGE_AVAILABLE) {
        const split = splitSection(section, PAGE_AVAILABLE);
        if (split) {
          pages.push([split[0]]);
          queue.unshift(split[1]);
          continue;
        }
      }
      page.push(section);
      used += gap + height;
      continue;
    }
    const split = splitSection(section, PAGE_AVAILABLE - used - gap);
    if (split) {
      page.push(split[0]);
      queue.unshift(split[1]);
    } else {
      queue.unshift(section);
    }
    pages.push(page);
    page = [];
    used = 0;
  }
  if (page.length > 0) pages.push(page);
  return pages;
}

// ---------------------------------------------------------------------------
// Le document
// ---------------------------------------------------------------------------
type Fiche = {
  key: string | null;
  name: string;
  tone: FicheTone;
  kicker: string;
  subtitle: string;
  tocSubtitle: string;
  sections: FicheSection[];
};

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "fiche";

export function fichesPdf(input: PdfProgramInput): FichesPdf {
  const fiches: Fiche[] = [];
  for (const group of ficheGroups(input.weeks)) {
    const first = group.occurrences[0]!.session;
    const weeks = weeksText(
      group.occurrences.map((o) => o.week.index),
      input.weeksCount,
    );
    const day = dayText(group.occurrences);
    const subtitle = [weeks, durationText(group.occurrences), day].filter(Boolean).join(" · ");
    if (group.discipline === "strength") {
      const sections = strengthSections(group);
      // Les exercices des tableaux ET des cadres (superset, EMOM).
      const count = sections.reduce(
        (sum, section) =>
          sum + (section.kind === "table" || section.kind === "group" ? section.rows.length : 0),
        0,
      );
      fiches.push({
        key: group.key,
        name: group.title,
        tone: "strength",
        kicker: `Musculation · ${first.session.sessionType}`,
        subtitle,
        tocSubtitle: ["Musculation", weeks.toLowerCase(), count ? `${count} exercices` : null]
          .filter(Boolean)
          .join(" · "),
        sections,
      });
    } else {
      fiches.push({
        key: group.key,
        name: group.title,
        tone: "hyrox",
        kicker: `${group.discipline === "hyrox" ? "Hyrox" : "Séance"} · ${first.session.sessionType}`,
        subtitle:
          group.occurrences.length > 1
            ? `${day ? `La séance du ${day.replace(" avec le coach", "")}` : "La séance"} évolue chaque semaine · ${durationText(group.occurrences)}`
            : subtitle,
        tocSubtitle: `Hyrox · ${weeks.toLowerCase()}`,
        sections: workloadSections(group, input.today),
      });
    }
  }
  const paces = paceRows(input.weeks.flatMap((week) => week.sessions.map((s) => s.session)));
  if (paces.length > 0) {
    fiches.push({
      key: null,
      name: "Allures",
      tone: "paces",
      kicker: "Repères",
      subtitle: "Les allures de ce programme, telles que publiées",
      tocSubtitle: "Repères · allures de course et ergomètres",
      // L'unité est dans chaque allure (« 6:15 /km », « 2:10 /500 m ») : plus de note (16/11).
      sections: [{ kind: "paces", rows: paces }],
    });
  }

  // Pages : le sommaire, puis chaque fiche (une ou plusieurs pages).
  const used = new Set<string>();
  const laidOut = fiches.map((fiche, index) => {
    let anchor = `sheet-${slug(fiche.name)}`;
    for (let n = 2; used.has(anchor); n++) anchor = `sheet-${slug(fiche.name)}-${n}`;
    used.add(anchor);
    return { fiche, index, anchor, pages: paginate(fiche.sections) };
  });
  const order: { anchor: string; label: string; ficheIndex: number | null }[] = [
    { anchor: "toc", label: "Sommaire", ficheIndex: null },
    ...laidOut.flatMap(({ fiche, index, anchor, pages }) =>
      pages.map((_, p) => ({
        anchor: p === 0 ? anchor : `${anchor}-suite-${p}`,
        // Les boutons ‹ › nomment la page voisine : « Force bas du corps (suite) ».
        label: p === 0 ? fiche.name : `${fiche.name} (suite)`,
        ficheIndex: index,
      })),
    ),
  ];
  const pageOf = new Map(order.map((page, i) => [page.anchor, i + 1]));
  const nav = (i: number, current: string): PdfNav => ({
    prev: i > 0 ? { anchor: order[i - 1]!.anchor, label: order[i - 1]!.label } : null,
    current: { label: current, anchor: "toc" },
    next:
      i < order.length - 1 ? { anchor: order[i + 1]!.anchor, label: order[i + 1]!.label } : null,
  });

  const toc: FichesTocPage = {
    kind: "toc",
    anchor: "toc",
    nav: nav(0, "Sommaire"),
    bookmark: "Sommaire",
    pageNumber: 1,
    title: "Fiches et repères",
    subtitle: "Le détail des séances renvoyées par l'agenda, et tes allures",
    rows: laidOut.map(({ fiche, anchor }) => ({
      key: fiche.key,
      title: fiche.name,
      subtitle: fiche.tocSubtitle,
      page: pageOf.get(anchor) ?? 0,
      tone: fiche.tone,
      anchor,
    })),
    note:
      laidOut.length > 0
        ? "Touche une fiche pour y aller. Les séances de l'agenda renvoient à ces fiches."
        : "Ce programme n'a pas de fiche : toutes ses séances sont détaillées dans l'agenda.",
  };

  const total = laidOut.length;
  const ficheNumber = new Map(laidOut.map(({ index }, i) => [index, i + 1]));
  const pages: FichePage[] = [];
  for (const { fiche, index, anchor, pages: chunks } of laidOut) {
    chunks.forEach((sections, p) => {
      const pageAnchor = p === 0 ? anchor : `${anchor}-suite-${p}`;
      const i = order.findIndex((entry) => entry.anchor === pageAnchor);
      pages.push({
        kind: "fiche",
        anchor: pageAnchor,
        nav: nav(i, `${fiche.name} · ${ficheNumber.get(index)} sur ${total}`),
        bookmark: p === 0 ? fiche.name : `${fiche.name} (suite)`,
        pageNumber: i + 1,
        tone: fiche.tone,
        kicker: fiche.kicker,
        title: p === 0 ? fiche.name : `${fiche.name} (suite)`,
        subtitle: fiche.subtitle,
        sections,
      });
    });
  }

  const header = `${input.title} · ${input.athleteName}`;
  return {
    documentTitle: `${header} · Fiches et repères`,
    fileName: `Fiches et repères - ${input.title} - ${input.athleteName} - v${input.version}.pdf`,
    headerTitle: header,
    // D-180 : « Programme hybride · Fiches et repères ».
    headerSubtitle: [programKindLabel(input.discipline), "Fiches et repères"]
      .filter(Boolean)
      .join(" · "),
    footer: `Coory · ${input.coachName} · Version ${input.version}`,
    pages: [toc, ...pages],
  };
}
