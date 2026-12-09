"use client";

import {
  ArrowDown,
  ArrowUp,
  Copy,
  CornerDownLeft,
  Link2,
  Repeat,
  SquareArrowOutUpLeft,
  StickyNote,
  Timer,
  Trash2,
  Ungroup,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";

import { ActionMenu } from "@/components/ui/overlay";
import { locate } from "@/domain/training/blocks/edit";
import type { Block, Sport } from "@/domain/training/blocks/schema";
import { groupText, stepName } from "@/domain/training/blocks/text";

// Le menu « ⋯ » d'un bloc (maquette menuSheet) : seulement ce qui a un sens pour ce bloc, à sa
// place ; « Supprimer » en dernier, en rouge.

export type BlockAction =
  | "refix"
  | "duplicate"
  | "repeat"
  | "superset"
  | "tempo"
  | "note"
  | "skipLast"
  | "ungroup"
  | "unwrap"
  | "up"
  | "down"
  | "remove";

export type BlockMenuEntry = {
  action: BlockAction;
  label: string;
  description?: string;
  icon: LucideIcon;
  destructive?: boolean;
};

const isResting = (block: Block | undefined) =>
  block?.t === "step" && (block.role === "recovery" || block.role === "rest");

// Le nom d'un bloc, pour le titre du menu et les boutons.
export function blockTitle(block: Block, sport: Sport): string {
  switch (block.t) {
    case "step":
      return stepName(
        block,
        block.sport ?? (sport === "hyrox" && !block.station ? "running" : sport),
      );
    case "exercise":
      return block.name;
    case "group":
      return block.format === "repeat" ? `Répéter × ${block.times ?? 1}` : groupText(block).title;
    case "text":
      return block.title ?? "Texte libre";
  }
}

export function blockMenuEntries(items: Block[], id: string): BlockMenuEntry[] {
  const found = locate(items, id);
  if (!found) return [];
  const block = found.list[found.index]!;
  const next = found.list[found.index + 1];
  const entries: BlockMenuEntry[] = [];
  // Un texte libre : Coory le relit dans la barre d'écriture (maquette v18, « refix »).
  if (block.t === "text" && block.lines.some((line) => line.trim() !== "")) {
    entries.push({
      action: "refix",
      label: "Ranger en blocs",
      description: "Coory lit le texte et en fait des blocs",
      icon: WandSparkles,
    });
  }
  entries.push(
    { action: "duplicate", label: "Dupliquer", icon: Copy },
    {
      action: "repeat",
      label: "Répéter ce bloc",
      description: "dans une répétition",
      icon: Repeat,
    },
  );
  if (
    block.t === "exercise" &&
    next &&
    (next.t === "exercise" || (next.t === "group" && next.format === "superset"))
  ) {
    entries.push({ action: "superset", label: "Superset avec le suivant", icon: Link2 });
  }
  if (block.t === "exercise" && !block.tempo) {
    entries.push({ action: "tempo", label: "Ajouter un tempo", icon: Timer });
  }
  if (block.t === "step" || block.t === "exercise") {
    entries.push({
      action: "note",
      label: block.note ? "Modifier la note" : "Ajouter une note",
      icon: StickyNote,
    });
  }
  if (
    block.t === "group" &&
    block.format === "repeat" &&
    block.items.length > 1 &&
    isResting(block.items[block.items.length - 1])
  ) {
    entries.push({
      action: "skipLast",
      label: block.skipLastRest ? "Garder la dernière récup" : "Sans la dernière récup",
      icon: CornerDownLeft,
    });
  }
  if (block.t === "group") {
    entries.push({
      action: "ungroup",
      label: "Défaire le bloc",
      description: "garde ce qu'il contient",
      icon: Ungroup,
    });
  }
  if (found.parent) {
    entries.push({ action: "unwrap", label: "Sortir du bloc", icon: SquareArrowOutUpLeft });
  }
  if (found.index > 0) entries.push({ action: "up", label: "Monter", icon: ArrowUp });
  if (found.index < found.list.length - 1) {
    entries.push({ action: "down", label: "Descendre", icon: ArrowDown });
  }
  entries.push({ action: "remove", label: "Supprimer", icon: Trash2, destructive: true });
  return entries;
}

export function BlockMenu({
  open,
  onClose,
  title,
  entries,
  onAction,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  entries: BlockMenuEntry[];
  onAction: (action: BlockAction) => void;
}) {
  return (
    <ActionMenu
      open={open}
      onClose={onClose}
      title={title}
      items={entries.map((entry) => ({
        label: entry.label,
        icon: entry.icon,
        ...(entry.description ? { description: entry.description } : {}),
        ...(entry.destructive ? { destructive: true } : {}),
        onSelect: () => onAction(entry.action),
      }))}
    />
  );
}
