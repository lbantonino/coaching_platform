import type { SessionCard } from "../blocks/cards";
import type { BookDay, BookEntry } from "./book";

// La découpe des semaines en feuilles A4 (tranche 6) : une semaine trop chargée continue sur une
// feuille « Semaine N (suite) », jamais au milieu d'un jour. Un jour plus haut qu'une feuille entière
// est seul sur ses feuilles, coupé entre deux séances (son en-tête se répète). Les hauteurs sont des
// estimations en points, d'après les tailles du rendu A4 (book-pdf.tsx) ; le test de rendu vérifie
// qu'aucune feuille ne déborde.

export const A4_LAYOUT = {
  // Hauteur utile d'une feuille (A4 = 841,89 pt, moins les marges, l'en-tête et le pied).
  body: 715,
  // « Semaine 1 · Reprise », ses dates et la ligne « Les autres jours : repos. ».
  weekHead: 66,
  // « Semaine 1 (suite) » et ses dates.
  suiteHead: 44,
  // Le carré du jour, son nom et sa date, le trait dessous.
  dayHead: 42,
  dayGap: 14,
  // L'étiquette, le titre et le total d'une séance.
  sessionHead: 32,
  sessionGap: 10,
  link: 14,
  line: 11,
  card: 12,
  cardGap: 3,
  groupHead: 18,
  groupPad: 10,
  // Signes par ligne de la colonne des valeurs : séance sur toute la largeur, ou à deux côte à côte.
  chars: { 1: 58, 2: 26 },
} as const;

const L = A4_LAYOUT;
type Columns = 1 | 2;

const wrapped = (text: string, chars: number) => Math.max(1, Math.ceil(text.length / chars));

export function cardHeight(card: SessionCard, columns: Columns): number {
  const chars = L.chars[columns];
  if (card.kind === "group") {
    const inner = card.cards.reduce(
      (sum, child) => sum + cardHeight(child, columns) + L.cardGap,
      0,
    );
    return (
      L.groupHead +
      (card.sub ? wrapped(card.sub, chars + 20) * L.line : 0) +
      inner +
      (card.footer ? L.line : 0) +
      L.groupPad
    );
  }
  const lines = card.lines.reduce((sum, line) => sum + wrapped(line, chars), 0);
  const subs = card.sub.reduce((sum, line) => sum + wrapped(line, chars), 0);
  const title = wrapped(card.title, Math.round(chars * 0.7));
  return L.card + Math.max(title, lines + subs, 1) * L.line;
}

export function sessionHeight(entry: BookEntry, columns: Columns): number {
  const cards = entry.cards.reduce((sum, card) => sum + cardHeight(card, columns) + L.cardGap, 0);
  const title = wrapped(entry.title, columns === 1 ? 46 : 20);
  return L.sessionHead + (title - 1) * 16 + cards + (entry.link ? L.link : 0);
}

// Deux séances d'un jour côte à côte ; au-delà, deux par rangée.
function rows(entries: BookEntry[]): BookEntry[][] {
  if (entries.length === 1) return [entries];
  const out: BookEntry[][] = [];
  for (let i = 0; i < entries.length; i += 2) out.push(entries.slice(i, i + 2));
  return out;
}

const rowHeight = (row: BookEntry[]) =>
  Math.max(...row.map((entry) => sessionHeight(entry, row.length === 1 ? 1 : 2))) + L.sessionGap;

export function dayHeight(day: BookDay): number {
  return L.dayHead + rows(day.sessions).reduce((sum, row) => sum + rowHeight(row), 0) + L.dayGap;
}

// Les jours d'une semaine, rangés en feuilles. Un jour trop haut est découpé entre ses rangées de
// séances, seul sur chacune de ses feuilles.
export function splitDays(days: BookDay[]): BookDay[][] {
  const sheets: BookDay[][] = [];
  let current: BookDay[] = [];
  let used: number = L.weekHead;
  const close = () => {
    if (current.length > 0) sheets.push(current);
    current = [];
    used = L.suiteHead;
  };
  for (const day of days) {
    const height = dayHeight(day);
    const room = L.body - used;
    if (height <= room) {
      current.push(day);
      used += height;
      continue;
    }
    if (height <= L.body) {
      close();
      current.push(day);
      used = height;
      continue;
    }
    // Plus haut qu'une feuille : seul, coupé entre ses rangées de séances.
    close();
    let chunk: BookEntry[] = [];
    const start = L.weekHead + L.dayHead + L.dayGap;
    let chunkUsed = start;
    for (const row of rows(day.sessions)) {
      const height = rowHeight(row);
      if (chunk.length > 0 && chunkUsed + height > L.body) {
        sheets.push([{ ...day, sessions: chunk }]);
        chunk = [];
        chunkUsed = start;
      }
      chunk.push(...row);
      chunkUsed += height;
    }
    if (chunk.length > 0) sheets.push([{ ...day, sessions: chunk }]);
    used = L.body;
  }
  close();
  return sheets.length > 0 ? sheets : [[]];
}
