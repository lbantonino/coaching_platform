import "server-only";

import { MAX_SESSIONS_PER_WEEK } from "@/domain/training/session-v2";
import { createClient } from "@/lib/supabase/server";

import { listTemplates } from "./templates";

// Départ (tranche 5, maquette v18) : ce que propose « Partir de ». Les modèles de programme (les
// miens d'abord, puis ceux de Coory) et, quand le sportif est connu, ses anciens programmes (« Copier
// un programme précédent » de sa fiche). Choisir l'un d'eux reprend son rythme et son organisation.
// L'organisation est DÉJÀ vérifiée par l'appelant.

export type StartOption = {
  kind: "template" | "copy";
  // D'où vient le choix : le menu de la fenêtre des modèles (10/12, point 9) le filtre.
  from: "mine" | "coory" | "copy";
  id: string;
  title: string;
  // Petite ligne au-dessus du titre : « Modèle Coory », « Mon modèle », « Son programme ».
  origin: string;
  // Sous le titre : « 8 sem. · 4 séances / sem. ».
  detail: string;
  weeksCount: number;
  sessionsPerWeek: number;
  scheduling: "ordered" | "fixed";
};

const detailOf = (weeks: number, perWeek: number) =>
  `${weeks} sem. · ${perWeek} séance${perWeek > 1 ? "s" : ""} / sem.`;

// Le rythme d'une source, tel quel jusqu'à 14 (plusieurs séances par jour, D-164) : le Départ
// l'affiche en plus de 1 à 7, et le garder ne retire aucune séance (relecture de la tranche 5, I1).
const perWeekOf = (value: unknown) =>
  Math.min(MAX_SESSIONS_PER_WEEK, Math.max(1, Math.round(Number(value) || 1)));

export async function loadStartTemplates(organizationId: string): Promise<StartOption[]> {
  const cards = await listTemplates(organizationId, { kind: "program" });
  const options = cards.map((card): StartOption => ({
    kind: "template",
    from: card.source === "coory" ? "coory" : "mine",
    id: card.id,
    title: card.title,
    origin: card.source === "coory" ? "Modèle Coory" : "Mon modèle",
    detail: card.detail,
    weeksCount: Math.min(52, Math.max(1, card.weeksCount ?? 1)),
    sessionsPerWeek: perWeekOf(card.sessionsPerWeek),
    scheduling: card.scheduling ?? "ordered",
  }));
  // Mes modèles d'abord (maquette : « Mes modèles », puis « Modèles Coory »).
  return [
    ...options.filter((option) => option.from === "mine"),
    ...options.filter((option) => option.from !== "mine"),
  ];
}

// Les programmes du sportif, du plus récent au plus ancien (archivés compris : un ancien programme
// se copie toujours).
export async function loadStartCopies(
  organizationId: string,
  athleteId: string,
): Promise<(StartOption & { status: string })[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("programs")
    .select(
      "id, title, weeks_count, status, program_drafts ( per_week:draft_json->sessionsPerWeek, scheduling:draft_json->weeks->0->>scheduling )",
    )
    .eq("organization_id", organizationId)
    .eq("athlete_id", athleteId)
    .order("start_date", { ascending: false });
  if (error) throw new Error("Lecture des programmes impossible.");
  return (data ?? []).map((row) => {
    const draft = Array.isArray(row.program_drafts) ? row.program_drafts[0] : row.program_drafts;
    const perWeek = perWeekOf(draft?.per_week);
    const weeks = Math.min(52, Math.max(1, row.weeks_count));
    return {
      kind: "copy",
      from: "copy",
      id: row.id,
      title: row.title,
      origin: "Son programme",
      detail: detailOf(weeks, perWeek),
      weeksCount: weeks,
      sessionsPerWeek: perWeek,
      scheduling: draft?.scheduling === "fixed" ? "fixed" : "ordered",
      status: row.status,
    };
  });
}

const DEFAULTS = { sessionsPerWeek: 3, weeksCount: 8, scheduling: "ordered" as const };

// Le premier choix du Départ : le modèle de l'adresse, sinon le dernier programme du sportif
// (« Copier un programme précédent »), sinon la page blanche.
export function startInitial(
  options: StartOption[],
  wanted: { templateId: string | null; copy: boolean },
) {
  const option =
    (wanted.templateId
      ? options.find((item) => item.kind === "template" && item.id === wanted.templateId)
      : undefined) ?? (wanted.copy ? options.find((item) => item.kind === "copy") : undefined);
  return option
    ? {
        choice: option.id,
        scheduling: option.scheduling,
        sessionsPerWeek: option.sessionsPerWeek,
        weeksCount: option.weeksCount,
      }
    : { choice: "blank", ...DEFAULTS };
}
