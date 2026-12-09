import { estimateBlocks } from "./blocks/estimate";
import type { SessionBody } from "./session-v2";

// Durée estimée d'une séance (décision d'Antonino du 10/11/2026, phase 4) : calculée d'après le
// contenu, et corrigeable par le coach (`durationManual`). Ce n'est qu'une estimation pour l'agenda,
// les cartes et les PDF (« ≈ 50 min ») ; les repères sont dans blocks/estimate.ts. Depuis la tranche 7,
// seules les séances en blocs sont estimées : une ancienne séance (v2) garde sa durée tant qu'elle
// n'est pas réécrite en blocs (l'éditeur, l'assistant et « Faire évoluer » écrivent en blocs).

// La séance avec sa durée recalculée (en minutes, entre 5 et 600), sauf si le coach l'a corrigée.
export function withEstimatedDuration<T extends SessionBody & { durationManual?: boolean }>(
  session: T,
): T {
  const content = session.content;
  if (session.durationManual || !("format" in content)) return session;
  const seconds = estimateBlocks(content).seconds;
  if (!seconds) return session;
  const minutes = Math.min(600, Math.max(5, Math.round(seconds / 60)));
  return minutes === session.durationMinutes ? session : { ...session, durationMinutes: minutes };
}
