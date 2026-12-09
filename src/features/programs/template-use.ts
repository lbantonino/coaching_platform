import type { AimDefaults } from "@/domain/training/program-plan";

// Règles partagées par la création de programmes et l'Assistant IA (D-178). Pures : utilisables dans
// le navigateur et testées par Vitest.

// Façon de viser pré-choisie : la course vise toujours l'allure (demande d'Antonino du 24/11/2026 ; la
// règle WIZ-F06 des maquettes ne la choisissait qu'avec une VMA connue, sinon les zones de FC) ; % du
// max si des maxima sont reliés à un exercice, sinon kg. Le coach peut toujours choisir les zones de FC.
export function aimFor(athlete: { hasLinkedMaxes: boolean } | undefined): AimDefaults {
  return {
    running: "pace",
    strength: athlete?.hasLinkedMaxes ? "pct" : "kg",
  };
}

// Les semaines se lisent du lundi au dimanche (C-9) : une date choisie revient au lundi de sa semaine.
export function mondayOf(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
