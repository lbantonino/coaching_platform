import type { SessionCard } from "../blocks/cards";
import type { BookDay, BookEntry, TocRow } from "./book";
import { columnGrow, type BookFiche, type FicheBlock, type FicheCell } from "./book-fiches";

// La découpe des feuilles A4 (tranche 6). Une semaine trop chargée continue sur « Semaine N (suite) »,
// jamais au milieu d'un jour ; un jour plus haut qu'une feuille est seul sur ses feuilles, coupé entre
// deux séances. Un long sommaire continue sur « Sommaire (suite) », une longue fiche sur « (suite) ».
// Les hauteurs sont estimées en points d'après les tailles du rendu A4 (book-pdf.tsx : texte de 9,5 pt,
// interligne 1,42) ; `scale` les majore. Le rendu compte ses pages : si une estimation était trop
// courte, il recommence avec une majoration plus forte (renderBook), pour que chaque « p. N » soit juste.

const BASE = 9.5;
const LINE = BASE * 1.42;
const em = (value: number) => value * BASE;
const lineOf = (size: number) => em(size) * 1.42;

export const A4_LAYOUT = {
  // Hauteur utile d'une feuille : 841,89 pt, moins les marges (34 + 46) et l'en-tête (≈ 30), moins
  // une petite marge de sûreté.
  body: 718,
  // Signes par ligne, séance sur toute la largeur (1) ou deux côte à côte (2) : la colonne des noms,
  // celle des valeurs, le titre d'une séance, le renvoi vers sa fiche, un texte libre.
  chars: {
    1: { name: 16, value: 70, title: 60, link: 92, text: 92 },
    2: { name: 12, value: 28, title: 20, link: 44, text: 44 },
  },
} as const;

const L = A4_LAYOUT;
type Columns = 1 | 2;
export type LayoutOptions = { scale?: number };

// Lignes d'un texte coupé aux espaces (une espace insécable ne coupe pas), `chars` signes au plus par
// ligne ; un mot plus long se coupe où il peut. Chaque saut de ligne commence une ligne.
export function wrapCount(text: string, chars: number): number {
  const width = Math.max(4, Math.floor(chars));
  let total = 0;
  for (const paragraph of text.split("\n")) {
    let lines = 1;
    let used = 0;
    for (const word of paragraph.split(" ").filter(Boolean)) {
      if (used === 0) {
        lines += Math.ceil(word.length / width) - 1;
        used = word.length % width || width;
      } else if (used + 1 + word.length <= width) {
        used += 1 + word.length;
      } else {
        lines += Math.ceil(word.length / width);
        used = word.length % width || width;
      }
    }
    total += lines;
  }
  return total;
}

// --- Les semaines ------------------------------------------------------------------
// Le rendu ajoute ≈ 3 pt par carte à la somme de ses marges et de ses lignes (mesuré).
const CARD_PAD = em(0.64) + 3.3;
const CARD_GAP = em(0.32);
const SUB_LINE = em(0.1) + lineOf(0.88);

export function cardHeight(card: SessionCard, columns: Columns, depth = 0): number {
  const c = L.chars[columns];
  // Chaque cadre imbriqué rétrécit la colonne des valeurs.
  const narrow = depth * 2;
  if (card.kind === "group") {
    const inner = card.cards.reduce((sum, child) => sum + cardHeight(child, columns, depth + 1), 0);
    const room = (columns === 1 ? 500 : 230) - depth * 11;
    const header =
      card.title.length * 5.6 +
      (card.aside ? card.aside.length * 5.3 + em(1.55) : 0) +
      (card.sub ? card.sub.length * 4.8 + em(0.55) : 0);
    const head = (card.aside ? lineOf(0.92) + em(0.24) : lineOf(0.86)) + (header > room ? 15 : 0);
    return (
      em(0.36) +
      head +
      CARD_GAP +
      inner +
      Math.max(0, card.cards.length - 1) * CARD_GAP +
      (card.footer ? CARD_GAP + CARD_PAD + LINE : 0) +
      em(0.42)
    );
  }
  if (!card.title) {
    const lines = [...card.lines, ...card.sub].reduce(
      (sum, line) => sum + wrapCount(line, c.text - narrow),
      0,
    );
    return CARD_PAD + Math.max(1, lines) * LINE;
  }
  const values =
    card.lines.reduce((sum, line) => sum + wrapCount(line, c.value - narrow), 0) * LINE +
    card.sub.reduce((sum, line) => sum + wrapCount(line, (c.value - narrow) * 1.08), 0) * SUB_LINE;
  return CARD_PAD + Math.max(wrapCount(card.title, c.name) * LINE, values, LINE);
}

export function sessionHeight(entry: BookEntry, columns: Columns): number {
  const c = L.chars[columns];
  const cards = entry.cards.reduce((sum, card) => sum + cardHeight(card, columns), 0);
  return (
    lineOf(0.76) +
    // Le titre et, à côté, la durée et les km (maquette v14).
    Math.max(wrapCount(entry.title, c.title) * em(1.2) * 1.18, entry.total ? lineOf(0.9) : 0) +
    em(0.25) +
    em(0.4) +
    cards +
    Math.max(0, entry.cards.length - 1) * CARD_GAP +
    (entry.link ? em(0.25) + em(0.1) + wrapCount(entry.link.text, c.link) * LINE : 0)
  );
}

// Une séance seule prend toute la largeur ; plusieurs, deux côte à côte par rangée.
function rows(entries: BookEntry[]): BookEntry[][] {
  if (entries.length <= 1) return [entries];
  const out: BookEntry[][] = [];
  for (let i = 0; i < entries.length; i += 2) out.push(entries.slice(i, i + 2));
  return out;
}

const ROW_GAP = em(1.2);
const rowHeight = (row: BookEntry[], columns: Columns) =>
  Math.max(0, ...row.map((entry) => sessionHeight(entry, columns)));

// Le carré du jour, son nom et sa date, le trait dessous, l'écart avant les séances ; et l'écart
// après le jour.
const DAY_HEAD = Math.max(em(2.5), em(1.5) * 1.12 + LINE) + em(0.6) + 1 + em(0.55) + 6;
const DAY_GAP = em(1.2);

export function dayHeight(day: BookDay): number {
  const columns: Columns = day.sessions.length > 1 ? 2 : 1;
  const list = rows(day.sessions);
  return (
    DAY_HEAD +
    list.reduce((sum, row) => sum + rowHeight(row, columns), 0) +
    Math.max(0, list.length - 1) * ROW_GAP +
    DAY_GAP
  );
}

const H4 = em(1.62) * 1.15;

// « Semaine 1 · Reprise », ses dates, « Les autres jours : repos. ».
export function weekHeadHeight(head: { heading: string; sub: string; restLine: string | null }) {
  return (
    wrapCount(head.heading, 55) * H4 +
    (head.sub ? em(0.2) + LINE + em(0.4) : 0) +
    (head.restLine ? lineOf(0.92) + em(0.6) : 0) +
    em(0.5)
  );
}

// Une séance plus haute que `room` : coupée entre ses cartes, chaque morceau seul sur sa feuille ;
// « (suite) » après le titre, le total en tête, le renvoi vers la fiche à la fin.
function splitSession(entry: BookEntry, room: number, scale: number): BookEntry[] {
  const part = (cards: SessionCard[], index: number, last: boolean): BookEntry => ({
    ...entry,
    title: index === 0 ? entry.title : `${entry.title} (suite)`,
    total: index === 0 ? entry.total : "",
    link: last ? entry.link : null,
    cards,
  });
  const parts: BookEntry[] = [];
  let cards: SessionCard[] = [];
  for (const card of entry.cards) {
    // Mesuré avec le renvoi : le dernier morceau le porte.
    const measured = { ...part([...cards, card], parts.length, false), link: entry.link };
    if (cards.length > 0 && sessionHeight(measured, 1) * scale > room) {
      parts.push(part(cards, parts.length, false));
      cards = [card];
    } else cards.push(card);
  }
  parts.push(part(cards, parts.length, true));
  return parts;
}

// Les morceaux d'un jour géant : une rangée de deux séances quand elle tient sur une feuille ; sinon
// chaque séance seule sur toute la largeur, coupée si elle est encore trop haute.
type DayUnit = { entries: BookEntry[]; alone: boolean };
function dayUnits(day: BookDay, room: number, scale: number): DayUnit[] {
  const units: DayUnit[] = [];
  for (const row of rows(day.sessions)) {
    if (rowHeight(row, 2) * scale <= room) {
      units.push({ entries: row, alone: false });
      continue;
    }
    for (const entry of row) {
      const parts =
        sessionHeight(entry, 1) * scale <= room ? [entry] : splitSession(entry, room, scale);
      units.push(...parts.map((part) => ({ entries: [part], alone: true })));
    }
  }
  return units;
}

// Les jours d'une semaine, rangés en feuilles. Un jour trop haut est découpé entre ses rangées de
// séances, seul sur chacune de ses feuilles (son en-tête se répète).
export function splitDays(
  days: BookDay[],
  heads: { first: number; suite: number },
  options: LayoutOptions = {},
): BookDay[][] {
  const scale = options.scale ?? 1;
  const sheets: BookDay[][] = [];
  let current: BookDay[] = [];
  let used = heads.first * scale;
  const close = () => {
    if (current.length > 0) sheets.push(current);
    current = [];
    used = heads.suite * scale;
  };
  for (const day of days) {
    const height = dayHeight(day) * scale;
    if (used + height <= L.body) {
      current.push(day);
      used += height;
      continue;
    }
    const firstSheet = sheets.length === 0 && current.length === 0;
    const head = (firstSheet ? heads.first : heads.suite) * scale;
    if (head + height <= L.body) {
      close();
      current.push(day);
      used += height;
      continue;
    }
    // Plus haut qu'une feuille : seul sur ses feuilles, coupé entre ses rangées de séances.
    close();
    const frame = (heads.suite + DAY_HEAD + DAY_GAP) * scale;
    const room = L.body - (Math.max(heads.first, heads.suite) + DAY_HEAD + DAY_GAP) * scale;
    let chunk: BookEntry[] = [];
    let chunkUsed = ((firstSheet ? heads.first : heads.suite) + DAY_HEAD + DAY_GAP) * scale;
    const flush = () => {
      if (chunk.length > 0) sheets.push([{ ...day, sessions: chunk }]);
      chunk = [];
      chunkUsed = frame;
    };
    for (const unit of dayUnits(day, room, scale)) {
      if (unit.alone) {
        flush();
        chunk = unit.entries;
        flush();
        continue;
      }
      const height = rowHeight(unit.entries, 2) * scale;
      if (chunk.length > 0 && chunkUsed + ROW_GAP * scale + height > L.body) flush();
      chunkUsed += (chunk.length > 0 ? ROW_GAP * scale : 0) + height;
      chunk.push(...unit.entries);
    }
    flush();
    used = L.body;
  }
  close();
  return sheets.length > 0 ? sheets : [[]];
}

// --- Le sommaire -------------------------------------------------------------------
// Une ligne du sommaire : les semaines deux par rangée, les fiches sur toute la largeur (maquette).
const tocRowHeight = (row: TocRow, half: boolean) =>
  em(1.1) +
  wrapCount(row.title, half ? 32 : 70) * LINE +
  (row.sub ? wrapCount(row.sub, half ? 40 : 88) * lineOf(0.9) : 0);
const TOC_GAP = em(0.42);
const SECTION_HEAD = lineOf(0.85) + em(0.9) + em(0.4);

export function coverHeadHeight(title: string, lead: string): number {
  return (
    em(0.6) +
    wrapCount(title, 34) * em(2.4) * 1.12 +
    em(0.25) +
    em(0.35) +
    wrapCount(lead, 92) * LINE +
    em(0.6)
  );
}
export const COVER_SUITE_HEAD = H4 + em(0.6);

export type CoverSheet = { weeks: TocRow[]; fiches: TocRow[] };

// Les lignes du sommaire (semaines deux par rangée, fiches une par rangée), rangées en feuilles ; un titre de partie ne reste jamais
// seul en bas d'une feuille.
export function splitCover(
  head: number,
  weeks: TocRow[],
  fiches: TocRow[],
  options: LayoutOptions = {},
): CoverSheet[] {
  const scale = options.scale ?? 1;
  const sheets: CoverSheet[] = [];
  let current: CoverSheet = { weeks: [], fiches: [] };
  let used = head * scale;
  for (const part of ["weeks", "fiches"] as const) {
    const list = part === "weeks" ? weeks : fiches;
    const per = part === "weeks" ? 2 : 1;
    for (let i = 0; i < list.length; i += per) {
      const pair = list.slice(i, i + per);
      const tallest = Math.max(...pair.map((row) => tocRowHeight(row, per === 2)));
      const height = ((current[part].length === 0 ? SECTION_HEAD : TOC_GAP) + tallest) * scale;
      if (used + height > L.body && (current.weeks.length > 0 || current.fiches.length > 0)) {
        sheets.push(current);
        current = { weeks: [], fiches: [] };
        used = (COVER_SUITE_HEAD + SECTION_HEAD + tallest) * scale;
      } else used += height;
      current[part].push(...pair);
    }
  }
  sheets.push(current);
  return sheets;
}

// --- Les fiches --------------------------------------------------------------------
// Largeur utile : 527 pt ; deux fiches côte à côte, 48,5 % chacune.
const WIDTH: Record<Columns, number> = { 1: 527, 2: 255 };
const textChars = (columns: Columns) => (columns === 1 ? 92 : 44);
// Le texte d'une fiche : interligne 1,5 (« .ft » de la maquette).
const TEXT_LINE = em(1.5);

function tableHeights(block: Extract<FicheBlock, { kind: "table" }>, columns: Columns) {
  const wide = block.head.length > 6;
  const size = wide ? 0.8 : 1;
  const lineH = lineOf(size);
  const total = block.head.reduce((sum, _, i) => sum + columnGrow(block, i), 0);
  const pad = em(wide ? 0.4 : 0.8);
  const chars = (i: number) =>
    Math.floor(((WIDTH[columns] * columnGrow(block, i)) / total - pad) / (em(size) * 0.56));
  const cell = (item: FicheCell, i: number) =>
    wrapCount(item.text, chars(i)) * lineH +
    (item.sub ? wrapCount(item.sub, chars(i) * 1.1) * lineOf(size * 0.9) : 0);
  const head =
    em(0.7) +
    Math.max(
      LINE * 0.88,
      ...block.head.map((text, i) => wrapCount(text, chars(i) * 1.1) * lineOf(size * 0.88)),
    ) +
    1;
  const rowsH = block.rows.map((row) => em(0.7) + Math.max(0, ...row.map(cell)) + 1);
  return { frame: em(0.4) + em(0.8) + head, rows: rowsH };
}

export function blockHeight(block: FicheBlock, columns: Columns): number {
  switch (block.kind) {
    case "kicker":
      return lineOf(0.86) + em(0.9) + em(0.2);
    case "table": {
      const { frame, rows: list } = tableHeights(block, columns);
      return frame + list.reduce((sum, row) => sum + row, 0);
    }
    case "para":
      return (
        block.lines.reduce((sum, line) => sum + wrapCount(line, textChars(columns)), 0) *
          TEXT_LINE +
        em(0.6)
      );
    case "list":
      return (
        block.items.reduce((sum, item) => sum + wrapCount(item, textChars(columns) - 3), 0) *
          TEXT_LINE +
        Math.max(0, block.items.length - 1) * em(0.2) +
        em(0.6)
      );
    case "tip":
      return em(0.4) + em(1.2) + wrapCount(block.text, textChars(columns) - 4) * LINE;
  }
}

export function ficheHeadHeight(fiche: BookFiche, columns: Columns, continued = false): number {
  const title = continued ? `${fiche.title} (suite)` : fiche.title;
  return (
    wrapCount(title, columns === 1 ? 55 : 26) * H4 +
    (!continued && fiche.lead ? em(0.35) + wrapCount(fiche.lead, textChars(columns)) * LINE : 0) +
    em(0.6)
  );
}

export function ficheHeight(fiche: BookFiche, columns: Columns): number {
  return (
    ficheHeadHeight(fiche, columns) +
    fiche.blocks.reduce((sum, block) => sum + blockHeight(block, columns), 0)
  );
}

export const fitsHalf = (fiche: BookFiche, options: LayoutOptions = {}) =>
  ficheHeight(fiche, 2) * (options.scale ?? 1) <= L.body;

// Le plus petit morceau d'un bloc : l'en-tête et une ligne d'un tableau, une ligne d'un texte.
function firstPiece(block: FicheBlock): FicheBlock {
  if (block.kind === "table") return { ...block, rows: block.rows.slice(0, 1) };
  if (block.kind === "para") return { ...block, lines: block.lines.slice(0, 1) };
  if (block.kind === "list") return { ...block, items: block.items.slice(0, 1) };
  return block;
}

type Taken = [FicheBlock | null, FicheBlock | null];

// Ce qui tient d'un bloc dans `room` points : le début (ou rien), et le reste (ou rien).
function take(block: FicheBlock, room: number, scale: number): Taken {
  const fits = (piece: FicheBlock) => blockHeight(piece, 1) * scale <= room;
  if (fits(block)) return [block, null];
  function cut<T>(items: T[], make: (part: T[]) => FicheBlock): Taken {
    let count = 0;
    while (count < items.length && fits(make(items.slice(0, count + 1)))) count += 1;
    if (count === 0) return [null, block];
    return [make(items.slice(0, count)), make(items.slice(count))];
  }
  if (block.kind === "table") return cut(block.rows, (list) => ({ ...block, rows: list }));
  if (block.kind === "para") return cut(block.lines, (lines) => ({ ...block, lines }));
  if (block.kind === "list") return cut(block.items, (items) => ({ ...block, items }));
  return [null, block];
}

// Les blocs d'une fiche seule sur toute la largeur, rangés en feuilles : un tableau se coupe entre
// deux lignes (son en-tête se répète), un texte entre deux lignes ; un petit titre reste avec la suite.
export function splitFiche(fiche: BookFiche, options: LayoutOptions = {}): FicheBlock[][] {
  const scale = options.scale ?? 1;
  const sheets: FicheBlock[][] = [];
  let current: FicheBlock[] = [];
  let used = ficheHeadHeight(fiche, 1) * scale;
  const close = () => {
    sheets.push(current);
    current = [];
    used = ficheHeadHeight(fiche, 1, true) * scale;
  };
  fiche.blocks.forEach((original, index) => {
    let block: FicheBlock | null = original;
    while (block) {
      const room = L.body - used;
      if (block.kind === "kicker") {
        const next = fiche.blocks[index + 1];
        const need =
          (blockHeight(block, 1) + (next ? blockHeight(firstPiece(next), 1) : 0)) * scale;
        if (need > room && current.length > 0) {
          close();
          continue;
        }
        current.push(block);
        used += blockHeight(block, 1) * scale;
        block = null;
        continue;
      }
      const [head, rest]: Taken = take(block, room, scale);
      if (head) {
        current.push(head);
        used += blockHeight(head, 1) * scale;
      }
      if (!rest) block = null;
      else if (!head && current.length === 0) {
        // Plus haut qu'une feuille vide (une seule ligne géante) : posé tel quel.
        current.push(rest);
        used += blockHeight(rest, 1) * scale;
        block = null;
      } else {
        close();
        block = rest;
      }
    }
  });
  if (current.length > 0 || sheets.length === 0) sheets.push(current);
  return sheets;
}
