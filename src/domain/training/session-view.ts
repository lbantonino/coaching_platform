import { asBlocksContent } from "./blocks/from-v2";
import { blocksHeadline, blocksStats } from "./blocks/text";
import { hyroxStationLabels } from "./hyrox-official";
import { formatPace } from "./pace";
import type { HyroxLine, SessionBody } from "./session-v2";

// Les formats de temps et de distance partagés, le titre court et les deux chiffres d'une séance
// (lus sur ses blocs), et la ligne d'une station Hyrox v2 (pour la conversion en blocs, from-v2).
// Depuis la tranche 7, plus aucune séance v2 n'est affichée « en lignes » : tout passe par les blocs.
// Fonctions pures, testées par Vitest.

// 20 -> « 20 s » ; 240 -> « 4 min » ; 105 -> « 1:45 min » ; 4800 -> « 1 h 20 ».
export function formatSeconds(total: number): string {
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (total >= 3600) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const clock = seconds
      ? `${String(rest).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
      : String(rest).padStart(2, "0");
    return rest || seconds ? `${hours} h ${clock}` : `${hours} h`;
  }
  return seconds ? `${minutes}:${String(seconds).padStart(2, "0")} min` : `${minutes} min`;
}

// Running (règle d'Antonino du 10/11/2026, pour TOUS les coachs) : une durée de course s'écrit
// toujours en minutes, jamais en heures : 4800 -> « 80 min » ; 105 -> « 1:45 min » ; 20 -> « 20 s ».
export function formatMinutes(total: number): string {
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds ? `${minutes}:${String(seconds).padStart(2, "0")} min` : `${minutes} min`;
}

// « 1 h 20 » -> « 80 min » dans un texte déjà écrit (séances v1 en texte) : même règle Running.
export function hoursToMinutes(text: string): string {
  return text.replace(
    /\b(\d+) h(?: (\d{1,2}))?(?![:\d])/g,
    (_, h: string, m?: string) => `${Number(h) * 60 + Number(m ?? 0)} min`,
  );
}

// Temps cible : « 25:00 », « 1:18:20 ».
export function formatClock(total: number): string {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mmss = `${String(minutes).padStart(hours ? 2 : 1, "0")}:${String(seconds).padStart(2, "0")}`;
  return hours ? `${hours}:${mmss}` : mmss;
}

// 1000 -> « 1 km » ; 1500 -> « 1,5 km » ; 800 -> « 800 m ».
export function formatMeters(meters: number): string {
  if (meters >= 1000 && meters % 100 === 0) {
    return `${String(meters / 1000).replace(".", ",")} km`;
  }
  return `${meters} m`;
}

export const formatKg = (kg: number) => `${String(kg).replace(".", ",")} kg`;

export const ergLabels = { skierg: "SkiErg", rowing: "Rameur", bike: "Bike" } as const;

// « Run 600 m · 5:45 /km », « Sled push 25 m · 102 kg », « Farmers carry 200 m · 2 × 16 kg »,
// « SkiErg 1 km · 2:10 /500 m », « Transition 30 s » (allures : règle du 16/11).
export function hyroxLine(line: HyroxLine): string {
  const target = (seconds?: number) => (seconds ? ` · ${formatClock(seconds)}` : "");
  switch (line.kind) {
    case "run":
      return `Run ${formatMeters(line.meters)}${line.paceSecPerKm ? ` · ${formatPace(line.paceSecPerKm)} /km` : ""}${target(line.targetSec)}`;
    case "station": {
      const amount =
        line.meters !== undefined
          ? ` ${formatMeters(line.meters)}`
          : line.reps !== undefined
            ? ` ${line.reps}`
            : "";
      const load =
        line.loadKg !== undefined
          ? line.station === "farmers_carry"
            ? ` · 2 × ${formatKg(line.loadKg)}`
            : ` · ${formatKg(line.loadKg)}`
          : "";
      const pace = line.pacePer500m ? ` · ${formatPace(line.pacePer500m)} /500 m` : "";
      return `${hyroxStationLabels[line.station]}${amount}${load}${pace}${target(line.targetSec)}`;
    }
    case "erg": {
      const amount =
        line.meters !== undefined
          ? ` ${formatMeters(line.meters)}`
          : line.seconds !== undefined
            ? ` ${formatSeconds(line.seconds)}`
            : "";
      const pace = line.pacePer500m ? ` · ${formatPace(line.pacePer500m)} /500 m` : "";
      return `${ergLabels[line.machine]}${amount}${pace}${target(line.targetSec)}`;
    }
    case "transition":
      return `Transition ${formatSeconds(line.seconds)}`;
    case "exercise": {
      const amount =
        line.reps !== undefined
          ? ` ${line.reps}`
          : line.meters !== undefined
            ? ` ${formatMeters(line.meters)}`
            : "";
      return `${line.name}${amount}${line.loadKg !== undefined ? ` · ${formatKg(line.loadKg)}` : ""}`;
    }
  }
}

// Le même titre court partout (programme en blocs, tranche 1) : « ≈ 50 min · 10,6 km »,
// « ≈ 60 min · 5 exercices » ; la durée toujours en minutes (règle du 11/11/2026).
// Une séance vidée dit « Séance vide. » (comme l'en-tête de l'éditeur), jamais une durée.
export function sessionHeadline(session: Pick<SessionBody, "content" | "durationMinutes">): string {
  const content = asBlocksContent(session.content);
  if (content.items.length === 0) return "Séance vide.";
  return blocksHeadline({ content, durationMinutes: session.durationMinutes });
}

// Deux chiffres d'une séance (panneau de l'éditeur, page d'une séance) : la durée, puis la distance,
// les séries ou les blocs, lus sur ses blocs.
export function sessionStats(
  session: Pick<SessionBody, "content" | "durationMinutes">,
): { label: string; value: string }[] {
  return blocksStats({
    content: asBlocksContent(session.content),
    durationMinutes: session.durationMinutes,
  });
}
