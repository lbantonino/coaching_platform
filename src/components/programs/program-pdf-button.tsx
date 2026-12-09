"use client";

import { FileDown, Printer, Smartphone } from "lucide-react";

import { MoreMenu } from "@/components/ui/more-menu";

import { usePdfViewer } from "./pdf-link";

// Bouton « PDF » d'un programme publié (phase 5 ; D-211 : un seul PDF ; tranche 6 : deux formats) : un
// petit menu « Téléphone » (une semaine par page, le format envoyé au sportif) ou « A4 à imprimer ».
// Nouvel onglet dans le navigateur ; dans l'app installée sur ordinateur, le PDF s'ouvre dans Coory,
// par-dessus la page (usePdfViewer). Depuis une séance, il s'ouvre sur sa semaine (#nameddest, compris
// par Chrome et Acrobat ; ailleurs, le bouton « Sommaire » y mène en un geste).
export function ProgramPdfButton({
  base,
  week,
  className,
}: {
  // « …/programmes/[programId]/pdf ».
  base: string;
  week?: number;
  className: string;
}) {
  const { open, viewer } = usePdfViewer("PDF du programme");
  const anchor = week ? `#nameddest=week-${week}` : "";
  return (
    <>
      <MoreMenu
        label="PDF du programme"
        title="PDF du programme"
        width={210}
        button={{
          className,
          content: (
            <>
              <FileDown aria-hidden size={13} strokeWidth={2} />
              PDF
            </>
          ),
        }}
        items={[
          { label: "Téléphone", icon: Smartphone, onSelect: () => open(`${base}${anchor}`) },
          {
            label: "A4 à imprimer",
            icon: Printer,
            onSelect: () => open(`${base}?format=a4${anchor}`),
          },
        ]}
      />
      {viewer}
    </>
  );
}
