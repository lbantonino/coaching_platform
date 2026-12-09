import { innerContext, baseContext, type CardRole } from "./cards";
import type { Block, Group, SessionContentV3 } from "./schema";
import {
  exerciseText,
  formatDuration,
  formatTotalDistance,
  groupText,
  sessionDistance,
  stepText,
  type TextContext,
} from "./text";

// La case d'une séance dans l'agenda (maquette v18 : tileBody, tileRows, fmtClock). En haut la durée
// façon Garmin (« 1:07:00 ») et les km ; puis chaque étape, son nom et sa valeur en gris ; un groupe
// dans un cadre « Répéter ×6 » ; le repos d'un exercice dans sa ligne ; « + N autres » au-delà du
// plafond. Les phrases sont celles de text.ts, comme l'éditeur et le PDF.

// La couleur de la petite barre d'une ligne : course (et marche) bleue, exercice rouge, station Hyrox
// jaune, autre sport gris, repos et récup gris clair (comme les lignes de l'éditeur).
export type TileTone = "run" | "strength" | "hyrox" | "other" | "rest";

export type TileRow =
  | { kind: "step"; role: CardRole; tone: TileTone; name: string; value: string; rest?: string }
  | { kind: "group"; format: Group["format"]; word: string; badge: string; rows: TileRow[] }
  | { kind: "note"; text: string };

// « 1:07:00 », « 45:00 » : les minutes arrondies, au moins une.
export function clockText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}:${String(minutes % 60).padStart(2, "0")}:00` : `${minutes}:00`;
}

const roleOf = (block: Extract<Block, { t: "step" }>): CardRole =>
  block.role === "recovery" || block.role === "rest"
    ? "rest"
    : block.role === "warmup" || block.role === "cooldown"
      ? block.role
      : "work";

function toneOf(block: Extract<Block, { t: "step" }>, ctx: TextContext): TileTone {
  if (block.role === "recovery" || block.role === "rest") return "rest";
  if (block.station) return "hyrox";
  const sport = block.sport ?? (ctx.sport === "hyrox" ? "running" : ctx.sport);
  return sport === "running" || sport === "walking" ? "run" : "other";
}

function rowsOf(items: Block[], ctx: TextContext, left: { n: number; more: number }): TileRow[] {
  const rows: TileRow[] = [];
  for (const block of items) {
    if (block.t === "text") {
      const text = (block.title ?? block.lines[0] ?? "").trim();
      if (!text) continue;
      if (left.n <= 0) {
        left.more += 1;
        continue;
      }
      rows.push({ kind: "note", text });
      left.n -= 1;
      continue;
    }
    if (left.n <= 0) {
      left.more += 1;
      continue;
    }
    left.n -= 1;
    if (block.t === "group") {
      const text = groupText(block);
      rows.push({
        kind: "group",
        format: block.format,
        word: text.title,
        badge: text.badge,
        rows: rowsOf(block.items, innerContext(ctx, block), left),
      });
      continue;
    }
    if (block.t === "exercise") {
      const text = exerciseText(block, ctx);
      rows.push({
        kind: "step",
        role: "work",
        tone: "strength",
        name: text.name,
        value: text.lines.join(", "),
        ...(!ctx.inRounds && block.restSec
          ? { rest: `repos ${formatDuration(block.restSec)}` }
          : {}),
      });
      continue;
    }
    const text = stepText(block, ctx);
    rows.push({
      kind: "step",
      role: roleOf(block),
      tone: toneOf(block, ctx),
      name: text.name,
      value: text.lines.join(", "),
    });
  }
  return rows;
}

export function tileModel(
  content: SessionContentV3,
  max: number,
): { rows: TileRow[]; more: number } {
  const left = { n: max, more: 0 };
  const rows = rowsOf(content.items, baseContext(content), left);
  return { rows, more: left.more };
}

// La durée enregistrée (elle garde la correction du coach), les km à partir de 300 m.
export function tileStats(
  content: SessionContentV3,
  durationMinutes: number,
): { clock: string | null; km: string | null } {
  if (content.items.length === 0) return { clock: null, km: null };
  const meters = sessionDistance(content);
  return {
    clock: durationMinutes > 0 ? clockText(durationMinutes * 60) : null,
    km: meters >= 300 ? formatTotalDistance(meters) : null,
  };
}
