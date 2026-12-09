import { hoursToMinutes } from "../session-view";
import {
  eachBlock,
  type Block,
  type Exercise,
  type Group,
  type SessionContentV3,
  type Sport,
  type Step,
  type Target,
} from "./schema";
import {
  abbreviate,
  exerciseText,
  groupText,
  shortParts,
  partsText,
  stepLoadText,
  stepName,
  stepText,
  targetShort,
  targetText,
  type LinePart,
  type TextContext,
} from "./text";

// Une séance en CARTES (D-187, test sur iPhone du 15/11/2026), depuis les blocs : une carte par étape
// ou exercice, une grande carte par groupe (imbriquée si le groupe l'est), et les lignes courtes des
// cartes repliées de l'agenda. Les phrases viennent toutes de text.ts.

export type CardRole = "warmup" | "work" | "rest" | "cooldown";

export type StepCard = {
  kind: "card";
  // La couleur de la barre : la discipline pour un exercice, gris pour un repos ou une transition.
  role: CardRole;
  title: string;
  aside?: string;
  lines: string[];
  // En gris, dessous : le repos, le tempo, la consigne.
  sub: string[];
  // Où est l'étape dans la séance : les id depuis la racine.
  path: string[];
  // Exercice lié à la Bibliothèque : « Voir dans la Bibliothèque ».
  exerciseId?: string;
};

export type GroupCard = {
  kind: "group";
  title: string;
  aside?: string;
  // Sous le titre : « chaque minute », « sans la dernière récup ».
  sub?: string;
  cards: SessionCard[];
  // En bas de la grande carte : « Repos 2 min / série ».
  footer?: string;
  path: string[];
};

export type SessionCard = StepCard | GroupCard;

// Max du sportif par exercice de la Bibliothèque (kg), pour les kilos estimés.
export type CardOptions = { maxes?: Record<string, number> };

export const ENVELOPE = new Set(["objective", "tip"]);
const ROUND_FORMATS = new Set<Group["format"]>(["superset", "circuit", "emom", "amrap", "fortime"]);

// Lignes écrites à la main (séances v1) : l'allure comme les applications de sport (règle du 16/11 :
// « 4 min @4:55 min/km » -> « 4 min · 4:55 /km ») et, en course, des minutes, jamais des heures.
const PACE = /\s*@\s*(\d+:\d{2}(?:\s?[–-]\s?\d+:\d{2})?)\s?min\s?\/\s?(km|500 ?m)/g;
function writtenText(text: string, sport: Sport): string {
  const paced = text
    .replace(
      PACE,
      (_, pace: string, unit: string) => ` · ${pace} /${unit === "km" ? "km" : "500 m"}`,
    )
    // Sans « @ » aussi : « à 4:40 min/km » -> « à 4:40 /km », « 2:10 min/500 m » -> « 2:10 /500 m ».
    .replace(/(\d:\d{2})\s?min\s?\/\s?km\b/g, "$1 /km")
    .replace(/(\d:\d{2})\s?min\s?\/\s?500 ?m\b/g, "$1 /500 m")
    // Sans unité : « 20 min @4:55 » -> « 20 min · 4:55 » (jamais « @ », règle du 16/11).
    .replace(/\s*@\s*(\d+:\d{2}(?:\s?[–-]\s?\d+:\d{2})?)/g, " · $1");
  return sport === "running" ? hoursToMinutes(paced) : paced;
}

function textRole(title?: string): CardRole {
  if (title && /^échauffement/i.test(title)) return "warmup";
  if (title && /^retour au calme/i.test(title)) return "cooldown";
  return "work";
}

export const innerContext = (ctx: TextContext, group: Group): TextContext => ({
  ...ctx,
  inRepeat: group.format === "repeat",
  inRounds: ROUND_FORMATS.has(group.format),
});

function cardsOf(items: Block[], path: string[], ctx: TextContext): SessionCard[] {
  return items.map((block): SessionCard => {
    const at = [...path, block.id];
    switch (block.t) {
      case "step": {
        const text = stepText(block, ctx);
        const role: CardRole =
          block.role === "recovery" || block.role === "rest"
            ? "rest"
            : block.role === "warmup" || block.role === "cooldown"
              ? block.role
              : "work";
        return { kind: "card", role, title: text.name, lines: text.lines, sub: text.sub, path: at };
      }
      case "exercise": {
        const text = exerciseText(block, ctx);
        return {
          kind: "card",
          role: "work",
          title: text.name,
          lines: text.lines,
          sub: text.sub,
          path: at,
          ...(block.exerciseId ? { exerciseId: block.exerciseId } : {}),
        };
      }
      case "text":
        return {
          kind: "card",
          role: textRole(block.title),
          title: block.title ?? "",
          lines: block.lines.map((line) => writtenText(line, ctx.sport)),
          sub: [],
          path: at,
        };
      case "group": {
        const text = groupText(block);
        const cards = cardsOf(block.items, at, innerContext(ctx, block));
        // Superset et circuit : le repos est la dernière carte du tour ; ailleurs, en bas du groupe.
        const restCard = block.format === "superset" || block.format === "circuit";
        if (text.rest && restCard) {
          cards.push({
            kind: "card",
            role: "rest",
            title: "Repos",
            lines: [text.rest],
            sub: [],
            path: [...at, "rest"],
          });
        }
        return {
          kind: "group",
          title: text.title,
          ...(text.badge ? { aside: text.badge } : {}),
          ...(text.sub ? { sub: text.sub } : {}),
          cards,
          ...(text.rest && !restCard ? { footer: `Repos ${text.rest}` } : {}),
          path: at,
        };
      }
    }
  });
}

export function baseContext(content: SessionContentV3, options: CardOptions = {}): TextContext {
  return {
    sport: content.sport,
    inRepeat: false,
    inRounds: false,
    ...(options.maxes ? { maxes: options.maxes } : {}),
    ...(content.hyroxDivision ? { hyroxDivision: content.hyroxDivision } : {}),
  };
}

export function blockCards(content: SessionContentV3, options: CardOptions = {}): SessionCard[] {
  return cardsOf(content.items, [], baseContext(content, options));
}

// ---------------------------------------------------------------------------
// Lignes courtes (cartes repliées de l'agenda, PDF)
// ---------------------------------------------------------------------------
export type ShortLine = { parts: LinePart[]; exercise: boolean };
export type CardLine =
  | ({ kind: "line" } & ShortLine)
  | { kind: "repeat"; times: number; lines: ShortLine[] }
  | { kind: "group"; label: string; lines: ShortLine[] };

const plain = (text: string): ShortLine => ({ parts: [{ text, tone: "plain" }], exercise: false });

// « Superset 4 séries », « EMOM 12 min », « Circuit 3 tours » ; un for time : son titre seul.
function groupLabel(group: Group): string {
  const text = groupText(group);
  if (group.format === "fortime") {
    const times = group.times ?? 1;
    return times >= 2 ? `${text.title} ${times} tours` : text.title;
  }
  // Un groupe titré écrit son format en tête de pastille (« Circuit · 3 tours ») : pas sur la ligne.
  const [first, ...rest] = text.badge.split(" · ");
  const badge = group.title !== undefined && rest.length > 0 ? rest.join(" · ") : (first ?? "");
  return `${text.title} ${badge}`.trim();
}

function shortLinesOf(items: Block[], ctx: TextContext): ShortLine[] {
  return items.flatMap((block): ShortLine[] => {
    if (block.t === "text") return [];
    if (block.t === "group") {
      const label = block.format === "repeat" ? `${block.times ?? 1} ×` : groupLabel(block);
      return [{ parts: [{ text: label, tone: "strong" }], exercise: true }];
    }
    const resting = block.t === "step" && (block.role === "recovery" || block.role === "rest");
    return [{ parts: shortParts(block, ctx), exercise: !resting }];
  });
}

// Séance en texte seul (v1) : la première ligne de chaque bloc, sinon son titre.
function writtenLines(items: Block[], sport: Sport): CardLine[] {
  return items.flatMap((block): CardLine[] => {
    if (block.t === "text") {
      const first = block.lines[0] ?? block.title;
      return first ? [{ kind: "line", ...plain(writtenText(first, sport)) }] : [];
    }
    if (block.t !== "group") return [];
    const lines = block.items.flatMap((inner) =>
      inner.t === "text" ? inner.lines.map((line) => plain(writtenText(line, sport))) : [],
    );
    return block.format === "repeat"
      ? [{ kind: "repeat", times: block.times ?? 1, lines }]
      : [{ kind: "group", label: groupLabel(block), lines }];
  });
}

// Un élément par bloc du premier niveau ; l'objectif et le conseil n'ont pas de ligne.
export function blockLines(content: SessionContentV3): CardLine[] {
  const items = content.items.filter((block) => !(block.t === "text" && ENVELOPE.has(block.id)));
  let textOnly = true;
  eachBlock(items, (block) => {
    if (block.t === "step" || block.t === "exercise") textOnly = false;
  });
  if (textOnly) return writtenLines(items, content.sport);
  const ctx = baseContext(content, {});
  return items.flatMap((block): CardLine[] => {
    if (block.t === "text") {
      // Muscu : l'échauffement et le retour au calme restent dans la séance dépliée (comme avant).
      if (content.sport === "strength" && (block.id === "warmup" || block.id === "cooldown"))
        return [];
      // Un titre seul (ancien bloc Hyrox « simple ») : ses étapes suivent, il n'ajoute pas de ligne.
      const first = block.lines[0];
      return first ? [{ kind: "line", ...plain(writtenText(first, content.sport)) }] : [];
    }
    if (block.t !== "group") {
      return shortLinesOf([block], ctx).map((line) => ({ kind: "line", ...line }));
    }
    const lines = shortLinesOf(block.items, innerContext(ctx, block));
    return block.format === "repeat"
      ? [{ kind: "repeat", times: block.times ?? 1, lines }]
      : [{ kind: "group", label: groupLabel(block), lines }];
  });
}

// --- Lignes détaillées (PDF) ------------------------------------------------
// Ce que la carte repliée laisse à la séance dépliée, le PDF l'imprime : la cible entière (« Z2 ·
// 135–150 bpm », bpm en gris comme avant la v3), la charge, le temps cible et la consigne (revue
// finale de la tranche 1, C1).
function targetParts(target: Target): LinePart[] {
  const short = targetShort(target);
  const full = targetText(target);
  return full.startsWith(short) && full !== short
    ? [
        { text: ` ${short}`, tone: "plain" },
        { text: full.slice(short.length), tone: "soft" },
      ]
    : [{ text: ` ${short}`, tone: "plain" }];
}

// « Sled push 50 m · 102 kg », « Wall balls 20 · 6 kg », « récup 1 min 30 Z1 · 100–120 bpm ».
export function detailLine(block: Step | Exercise, ctx: TextContext): ShortLine {
  if (block.t === "exercise") {
    const text = exerciseText(block, ctx);
    const parts: LinePart[] = [{ text: abbreviate(text.name), tone: "strong" }];
    if (text.lines.length > 0) parts.push({ text: ` ${text.lines.join(" · ")}`, tone: "plain" });
    if (text.sub.length > 0) parts.push({ text: ` · ${text.sub.join(" · ")}`, tone: "soft" });
    return { parts, exercise: true };
  }
  const resting = block.role === "recovery" || block.role === "rest";
  const bare: Step = { ...block };
  delete bare.target;
  const load = stepLoadText(block, ctx);
  const { sub } = stepText(block, ctx);
  const parts: LinePart[] = [
    ...shortParts(bare, ctx),
    ...(block.target ? targetParts(block.target) : []),
    ...(load ? [{ text: ` · ${load}`, tone: "plain" as const }] : []),
    ...(sub.length > 0 ? [{ text: ` · ${sub.join(" · ")}`, tone: "soft" as const }] : []),
  ];
  return { parts, exercise: !resting };
}

function detailItems(items: Block[], ctx: TextContext): ShortLine[] {
  return items.flatMap((block): ShortLine[] => {
    if (block.t === "text") {
      return [...(block.title ? [block.title] : []), ...block.lines].map((line) =>
        plain(writtenText(line, ctx.sport)),
      );
    }
    if (block.t === "group") {
      const label = block.format === "repeat" ? `${block.times ?? 1} ×` : groupLabel(block);
      return [
        { parts: [{ text: label, tone: "strong" }], exercise: true },
        ...groupDetail(block, ctx),
      ];
    }
    return [detailLine(block, ctx)];
  });
}

// Les lignes d'un groupe, puis ses réglages (« Temps cible 10:00 », « limite 20 min », « Repos 1 min
// 30 / tour »).
function groupDetail(group: Group, ctx: TextContext): ShortLine[] {
  const text = groupText(group);
  return [
    ...detailItems(group.items, innerContext(ctx, group)),
    ...(text.sub ? [plain(text.sub)] : []),
    ...(text.rest ? [plain(`Repos ${text.rest}`)] : []),
  ];
}

// Les cartes de l'agenda du PDF : les lignes des cartes repliées, détaillées. Une séance en texte seul
// (v1) garde ses lignes écrites ; un texte titré avec des lignes (réglages d'un ancien bloc Hyrox
// simple, « Gammes ») devient un groupe ; un titre seul n'ajoute rien (ses étapes suivent).
export function detailLines(content: SessionContentV3): CardLine[] {
  const items = content.items.filter((block) => !(block.t === "text" && ENVELOPE.has(block.id)));
  let textOnly = true;
  eachBlock(items, (block) => {
    if (block.t === "step" || block.t === "exercise") textOnly = false;
  });
  if (textOnly) return writtenLines(items, content.sport);
  const ctx = baseContext(content, {});
  return items.flatMap((block): CardLine[] => {
    if (block.t === "text") {
      const lines = block.lines.map((line) => plain(writtenText(line, content.sport)));
      if (lines.length === 0) return [];
      return block.title
        ? [{ kind: "group", label: block.title, lines }]
        : lines.map((line) => ({ kind: "line", ...line }));
    }
    if (block.t !== "group") return [{ kind: "line", ...detailLine(block, ctx) }];
    const lines = groupDetail(block, ctx);
    return block.format === "repeat"
      ? [{ kind: "repeat", times: block.times ?? 1, lines }]
      : [{ kind: "group", label: groupLabel(block), lines }];
  });
}

// --- Aperçu de la barre d'écriture (tranche 3) -----------------------------------------------------
// « Voici ce que j'ai compris » (maquette v18, writePreview) : une ligne par bloc, en retrait dans un
// groupe ; une répétition simple tient sur une ligne (« 6 × 1000 m à 4:10 /km · récup 2 min ») ; un
// texte non compris est « gardé tel quel ». La charge et le repos se lisent (lignes détaillées).
export type PreviewRow =
  { kind: "line"; depth: number; strong: boolean; text: string } | { kind: "free"; text: string };

const NAMED_ROLES = new Set(["Échauffement", "Retour au calme"]);

function previewLine(block: Step | Exercise, ctx: TextContext): string {
  const text = partsText(detailLine(block, ctx).parts);
  if (block.t !== "step" || block.station) return text;
  const name = stepName(block, ctx.sport);
  return NAMED_ROLES.has(name) && !text.startsWith(name) ? `${name} ${text}` : text;
}

function previewOf(items: Block[], ctx: TextContext, depth: number, out: PreviewRow[]) {
  for (const block of items) {
    if (block.t === "text") {
      const text = [block.title, ...block.lines].filter(Boolean).join(" ");
      if (!text) continue;
      out.push(depth === 0 ? { kind: "free", text } : { kind: "line", depth, strong: false, text });
      continue;
    }
    if (block.t !== "group") {
      out.push({ kind: "line", depth, strong: false, text: previewLine(block, ctx) });
      continue;
    }
    const inner = innerContext(ctx, block);
    const skip = block.skipLastRest ? " (sans la dernière récup)" : "";
    const simple =
      block.format === "repeat" &&
      block.items.length <= 2 &&
      block.items.every((item) => item.t === "step" || item.t === "exercise");
    if (simple) {
      const parts = block.items.map((item) => previewLine(item as Step | Exercise, inner));
      const text = `${block.times ?? 1} × ${parts.join(" · ")}${skip}`;
      out.push({ kind: "line", depth, strong: false, text });
      continue;
    }
    const head = block.format === "repeat" ? `${block.times ?? 1} fois` : groupLabel(block);
    out.push({ kind: "line", depth, strong: true, text: `${head}${skip} :` });
    previewOf(block.items, inner, depth + 1, out);
    const text = groupText(block);
    if (text.sub) out.push({ kind: "line", depth: depth + 1, strong: false, text: text.sub });
    if (text.rest) {
      out.push({ kind: "line", depth: depth + 1, strong: false, text: `Repos ${text.rest}` });
    }
  }
}

export function previewRows(content: SessionContentV3): PreviewRow[] {
  const out: PreviewRow[] = [];
  previewOf(content.items, baseContext(content, {}), 0, out);
  return out;
}
