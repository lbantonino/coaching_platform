"use client";

import { Download, Files, Printer, Smartphone } from "lucide-react";
import { useId } from "react";

import { PdfLink } from "@/components/programs/pdf-link";
import { DialogHeader, Overlay } from "@/components/ui/overlay";

import { useDesktop } from "../_blocs/program-agenda";

export type PreviewFormat = "phone" | "a4";

// Les notes de la maquette v18 (fenêtre « Aperçu du PDF ») : ce que montre chaque format.
const NOTES: Record<PreviewFormat, string> = {
  phone:
    "Format téléphone : une semaine par page (la page s'allonge si besoin), chaque jour avec sa date, une carte par étape, le repos dans la carte de l'exercice, la durée et les kilomètres à côté du titre. Le sommaire et les « p. 10 » sont des liens dans le vrai fichier.",
  a4: "A4 à imprimer : chaque jour avec sa date, ses séances en dessous (côte à côte s'il y en a deux), une carte par étape, le repos dans la carte de l'exercice. La durée et les kilomètres sont à côté du titre de chaque séance. Une semaine trop chargée continue sur une feuille « (suite) », jamais au milieu d'un jour.",
};

// Le choix du format : resserré sur téléphone ; sur un écran plus étroit que 390 px, il passe sous
// « Fiches » (min-w) plutôt que d'écraser ses icônes.
const segment =
  "flex h-11 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[14px] leading-[normal] font-semibold whitespace-nowrap text-muted transition-[color,background-color,box-shadow,scale] duration-150 active:scale-[0.98] aria-pressed:bg-dlg-segment-active aria-pressed:text-text aria-pressed:shadow-[0_1px_3px_rgba(23,21,29,0.12)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dlg-accent md:h-[38px] md:gap-2 md:px-3.5";

const downloadClass =
  "inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-surface px-3.5 text-[14px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 enabled:hover:bg-surface-2 enabled:active:scale-[0.98] disabled:text-faint max-md:w-full md:h-[38px] md:text-[13.5px] [&[href]]:hover:bg-surface-2 [&[href]]:active:scale-[0.98]";

// « Aperçu du PDF » (tranche 6, maquette v18) : le PDF tel que la publication le produira, calculé
// depuis le brouillon enregistré (ou le modèle). Ordinateur : le fichier dans un cadre, rechargé à
// chaque enregistrement (`revision`) ; téléphone : « Ouvrir l'aperçu » dans le lecteur du téléphone.
// `onFiches` absent (modèle Coory, lecture seule) : pas de réglage des fiches.
// « Télécharger » (10/12, point 8) : le PDF PUBLIÉ au format choisi (`download`) ; avant la
// publication (null), le bouton attend, avec la raison écrite dessous ; un modèle (undefined) n'en a pas.
export function PdfPreview({
  open,
  onClose,
  href,
  revision,
  format,
  onFormat,
  ficheCount,
  onFiches,
  download,
}: {
  open: boolean;
  onClose: () => void;
  // « …/programmes/[programId]/apercu-pdf » ou « …/modeles/[templateId]/apercu-pdf ».
  href: string;
  revision: number;
  format: PreviewFormat;
  onFormat: (format: PreviewFormat) => void;
  ficheCount: number;
  onFiches?: () => void;
  // « …/programmes/[programId]/pdf » et le numéro de la version publiée.
  download?: { base: string; version: number } | null;
}) {
  const titleId = useId();
  const reasonId = useId();
  const desktop = useDesktop();
  const file = `${href}?format=${format === "a4" ? "a4" : "telephone"}&v=${revision}`;
  return (
    <Overlay
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      size={desktop ? "document" : "form"}
    >
      <DialogHeader titleId={titleId} title="Aperçu du PDF" onClose={onClose} />
      <div className="flex min-h-0 flex-auto flex-col gap-3.5 px-5 pt-1 pb-[22px] md:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          {onFiches ? (
            <button
              type="button"
              onClick={onFiches}
              className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-surface px-3 text-[14px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.98] md:h-[38px] md:px-3.5 md:text-[13.5px]"
            >
              <Files aria-hidden size={16} strokeWidth={1.9} className="shrink-0" />
              Fiches
              {/* Un compteur rectangulaire, jamais une capsule (16/11/2026). */}
              <span className="rounded-[6px] bg-surface-2 px-1.5 text-[12.5px] leading-[20px] font-semibold text-text-2 tabular-nums">
                {ficheCount}
              </span>
            </button>
          ) : null}
          <div
            role="group"
            aria-label="Format"
            className="grid min-w-[13.5rem] flex-1 auto-cols-fr grid-flow-col gap-1 rounded-[13px] bg-dlg-segment p-1 md:ml-auto md:flex-none"
          >
            <button
              type="button"
              aria-pressed={format === "phone"}
              onClick={() => onFormat("phone")}
              className={segment}
            >
              <Smartphone aria-hidden size={15} strokeWidth={1.9} className="shrink-0" />
              Téléphone
            </button>
            <button
              type="button"
              aria-pressed={format === "a4"}
              onClick={() => onFormat("a4")}
              className={segment}
            >
              <Printer aria-hidden size={15} strokeWidth={1.9} className="shrink-0" />
              A4
            </button>
          </div>
        </div>
        <p className="max-w-[78ch] text-[13.5px] leading-[1.5] text-pretty text-muted">
          {NOTES[format]}
        </p>
        {download === undefined ? null : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 max-md:order-last">
            {download ? (
              <a
                href={`${download.base}?${format === "a4" ? "format=a4&" : ""}telecharger`}
                className={downloadClass}
              >
                <Download aria-hidden size={15} strokeWidth={1.9} className="shrink-0" />
                Télécharger
              </a>
            ) : (
              <button type="button" disabled aria-describedby={reasonId} className={downloadClass}>
                <Download aria-hidden size={15} strokeWidth={1.9} className="shrink-0" />
                Télécharger
              </button>
            )}
            <span id={reasonId} className="text-[13px] leading-[1.4] text-muted">
              {download
                ? `Version publiée v${download.version}, ${format === "a4" ? "A4" : "téléphone"}.`
                : "Publie le programme pour télécharger le PDF."}
            </span>
          </div>
        )}
        {desktop ? (
          open ? (
            <iframe
              src={file}
              title={`Aperçu du PDF, ${format === "a4" ? "A4" : "téléphone"}`}
              className="min-h-0 w-full flex-1 rounded-[12px] bg-surface-2 inset-ring inset-ring-line"
            />
          ) : null
        ) : (
          <PdfLink
            href={file}
            title="Aperçu du PDF"
            className="inline-flex h-[52px] items-center justify-center rounded-[12px] bg-cta px-[22px] text-[15px] font-semibold text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.98]"
          >
            Ouvrir l&apos;aperçu
          </PdfLink>
        )}
      </div>
    </Overlay>
  );
}
