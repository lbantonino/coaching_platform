import { SPORTS, sportLabels, type Sport } from "./blocks/schema";

// Onglet « Modèles de séance » (tranche 5, maquette v18) : les modèles groupés par sport, dans
// l'ordre « Musculation, Hyrox, Running, Autres sports, À écrire ». Un modèle encore vide (« Nouveau
// modèle » jamais écrit) est « À écrire », quel que soit son sport.

export type SessionTemplateGroup = "strength" | "hyrox" | "running" | "other" | "draft";

export const SESSION_TEMPLATE_GROUPS: { key: SessionTemplateGroup; label: string }[] = [
  { key: "strength", label: "Musculation" },
  { key: "hyrox", label: "Hyrox" },
  { key: "running", label: "Running" },
  { key: "other", label: "Autres sports" },
  { key: "draft", label: "À écrire" },
];

// `discipline` : la colonne du modèle (un des 9 sports, ou « hybrid » pour un ancien modèle).
export function sessionTemplateGroup(discipline: string, empty: boolean): SessionTemplateGroup {
  if (empty) return "draft";
  return discipline === "strength" || discipline === "hyrox" || discipline === "running"
    ? discipline
    : "other";
}

// L'étiquette de la carte : le sport (« Vélo »), « À écrire » pour un modèle vide.
export function sessionTemplateLabel(discipline: string, empty: boolean): string {
  if (empty) return "À écrire";
  if (discipline === "hybrid") return "Hybride";
  return (SPORTS as readonly string[]).includes(discipline)
    ? sportLabels[discipline as Sport]
    : sportLabels.other;
}
