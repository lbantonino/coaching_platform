// La pile des pages visitées dans un onglet (demande d'Antonino du 10/12/2026, point 5) : le retour
// de l'app ramène à la page d'où l'on vient, puis à celle d'avant, et ainsi de suite. Revenir sur une
// page déjà dans la pile la coupe à cet endroit : deux pages ne se renvoient plus l'une à l'autre à
// l'infini (modèle Coory ↔ sa copie, fiche ↔ programme). Fonctions pures, testées par Vitest.

export const STACK_LIMIT = 30;

const pathOf = (href: string) => href.split("?")[0] ?? href;

// « Créer un exercice », « Nouveau sportif », « …/nouveau-programme » : jamais une destination de
// retour (revenir sur un formulaire vide n'a pas de sens).
const isCreation = (href: string) => /\/(nouveau|nouvelle)(-[a-z]+)?$/.test(pathOf(href));

// L'arrivée sur une page. `left` : la page quittée ; `replaced` : la page quittée a été remplacée
// (une copie qui prend la place de l'original). `adjacent` : le haut de la pile est la page juste
// avant dans l'historique du navigateur (le retour peut alors reculer d'un pas).
export function arrive(
  stack: string[],
  move: { left: string | null; arrived: string; replaced: boolean },
): { stack: string[]; adjacent: boolean } {
  const arrivedPath = pathOf(move.arrived);
  const found = stack.map(pathOf).lastIndexOf(arrivedPath);
  if (found >= 0) return { stack: stack.slice(0, found), adjacent: false };
  if (move.replaced) return { stack, adjacent: true };
  const { left } = move;
  if (!left || pathOf(left) === arrivedPath || isCreation(left)) return { stack, adjacent: false };
  return { stack: [...stack, left].slice(-STACK_LIMIT), adjacent: true };
}

// La page où ramène le retour, ou null pour garder la destination habituelle du lien (pile vide, ou
// le haut est cette page même ou une de ses sous-pages, comme une séance du programme ouvert).
export function backTarget(stack: string[], here: string): string | null {
  const top = stack.at(-1);
  if (!top) return null;
  const herePath = pathOf(here);
  const topPath = pathOf(top);
  if (topPath === herePath || topPath.startsWith(`${herePath}/`)) return null;
  return top;
}
