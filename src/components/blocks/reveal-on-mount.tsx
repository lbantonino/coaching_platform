"use client";

import { useEffect, useRef } from "react";

// Séance choisie depuis le tableau de bord (demande d'Antonino du 28/11/2026) : à l'arrivée dans la vue
// Liste de l'agenda, sa ligne est amenée au milieu de l'écran. Rendu dans l'élément à montrer.
export function RevealOnMount() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    ref.current?.parentElement?.scrollIntoView({ block: "center" });
  }, []);
  return <span ref={ref} hidden />;
}
