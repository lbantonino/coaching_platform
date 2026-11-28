import type { MenuAnchor } from "@/components/ui/overlay";

// Bulle de l'ordinateur accrochée à un élément de l'agenda (D-204, « Nouvelle séance » ; 28/11, une
// séance ouverte en fenêtre) : à droite de l'élément (à gauche s'il n'y a pas la place), alignée sur
// lui, sans sortir de l'écran. Sa hauteur suit la fenêtre (720 px au plus, 24 px des bords : Overlay).
export type SlotRect = { left: number; right: number; top: number };

export const DESKTOP = "(min-width: 1024px)";
const POPOVER_WIDTH = 440;
const EDGE = 16;

export function popoverAnchor(rect: SlotRect): MenuAnchor {
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - 2 * EDGE);
  const right = rect.right + 8;
  const x =
    right + width <= window.innerWidth - EDGE ? right : Math.max(EDGE, rect.left - 8 - width);
  const height = Math.min(720, window.innerHeight - 48);
  const y = Math.max(24, Math.min(rect.top - 24, window.innerHeight - 24 - height));
  return { x, y, side: "top", width };
}

// Séance touchée dans la grille de l'agenda : sa place à l'écran, lue par la fenêtre de la séance
// juste après la navigation (agenda/@modal). Oubliée au bout de 3 s (lien ouvert autrement).
let origin: (SlotRect & { at: number }) | null = null;

export function rememberSessionOrigin(rect: SlotRect) {
  origin = { left: rect.left, right: rect.right, top: rect.top, at: Date.now() };
}

export function takeSessionOrigin(): SlotRect | null {
  const taken = origin;
  origin = null;
  return taken && Date.now() - taken.at < 3000 ? taken : null;
}
