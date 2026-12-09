"use client";

import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import {
  dlgDestructiveLinkClass,
  dlgLabelClass,
  dlgPrimaryButtonClass,
} from "@/components/ui/dialog-styles";
import { DialogFooter, Sheet } from "@/components/ui/overlay";
import { SwitchControl } from "@/components/ui/switch";
import type { FicheMeta } from "@/domain/training/pdf/book-fiches";
import { FICHE_LIMITS, type MineFiche } from "@/domain/training/pdf/fiche-settings";
import type { BookTone } from "@/domain/training/pdf/book-session";
import type { SavedFiche } from "@/features/programs/saved-fiches-schema";

// Les fiches du PDF dans l'éditeur (tranche 6, maquette v18, option B du 08/12) : un interrupteur par
// fiche, « Ajouter une fiche » en texte libre, « Mes fiches enregistrées » d'un programme à l'autre.

// La barre de couleur d'une fiche : un rectangle, jamais un rond (16/11/2026).
const BARS: Record<BookTone, string> = {
  running: "bg-run-fill",
  strength: "bg-strength-fill",
  hyrox: "bg-hyrox-fill",
  other: "bg-line-2",
};

// Champs blancs façon Apple (règle du 29/11) : fond de carte, fin contour, violet au focus.
const field =
  "w-full rounded-[12px] bg-surface px-3.5 text-[16px] font-medium text-text inset-ring inset-ring-field-ring outline-none placeholder:font-normal placeholder:text-faint focus:inset-ring-[1.5px] focus:inset-ring-violet lg:text-[15px]";

// Première ligne d'une fiche enregistrée, sans sa puce.
const firstLine = (text: string) =>
  (text.split("\n").find((line) => line.trim()) ?? "").trim().replace(/^[-•*–]\s*/, "");

export function FichesSheet({
  open,
  onClose,
  fiches,
  saved,
  onToggle,
  onEdit,
  onAdd,
  onUse,
}: {
  open: boolean;
  onClose: () => void;
  // Toutes les fiches, dans l'ordre du PDF (allFiches).
  fiches: FicheMeta[];
  // « Mes fiches enregistrées » pas encore dans ce programme.
  saved: SavedFiche[];
  onToggle: (key: string) => void;
  onEdit: (id: string) => void;
  onAdd: () => void;
  onUse: (fiche: SavedFiche) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Fiches du PDF"
      subtitle="Coory remplit les siennes avec les séances et le profil du sportif : elles suivent toutes seules. Les tiennes s'écrivent en texte libre."
      footer={
        <DialogFooter
          start
          primary={
            <button type="button" onClick={onClose} className={dlgPrimaryButtonClass}>
              Terminé
            </button>
          }
        />
      }
    >
      <ul className="flex flex-col">
        {fiches.map((fiche) => (
          <li
            key={fiche.key}
            className="flex min-h-[60px] items-center gap-3 border-b border-line py-2 last:border-b-0"
          >
            <span
              aria-hidden
              className={`w-1 self-stretch rounded-[2px] ${BARS[fiche.tone ?? "other"]} ${fiche.on ? "" : "opacity-35"}`}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                className={`truncate text-[14.5px] leading-[1.3] font-semibold ${fiche.on ? "text-text" : "text-muted"}`}
              >
                {fiche.title}
              </span>
              <span className="text-[12.5px] leading-[1.4] text-pretty text-muted">
                {fiche.source}
              </span>
            </span>
            {fiche.kind === "mine" ? (
              <button
                type="button"
                onClick={() => onEdit(fiche.key.slice("mine-".length))}
                aria-label={`Modifier la fiche « ${fiche.title} »`}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[11px] bg-surface px-3 text-[13px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.97] lg:h-8 lg:rounded-[9px] lg:text-[12.5px]"
              >
                <Pencil aria-hidden size={13} strokeWidth={2} />
                Modifier
              </button>
            ) : null}
            <SwitchControl
              checked={fiche.on}
              onChange={() => onToggle(fiche.key)}
              label={`« ${fiche.title} » dans le PDF`}
            />
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex h-11 items-center justify-center gap-2 self-start rounded-[12px] bg-surface px-4 text-[14px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.98] max-md:self-stretch"
      >
        <Plus aria-hidden size={16} strokeWidth={2.2} />
        Ajouter une fiche
      </button>
      {saved.length > 0 ? (
        <section aria-labelledby="mes-fiches" className="flex flex-col gap-2 pt-1">
          <h3 id="mes-fiches" className={dlgLabelClass}>
            Mes fiches enregistrées
          </h3>
          <ul className="flex flex-col gap-1.5">
            {saved.map((fiche) => (
              <li key={fiche.id}>
                <button
                  type="button"
                  onClick={() => onUse(fiche)}
                  aria-label={`Ajouter « ${fiche.title} » au PDF`}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-[12px] bg-surface px-3.5 py-2 text-left inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.99]"
                >
                  <FileText
                    aria-hidden
                    size={17}
                    strokeWidth={1.8}
                    className="shrink-0 text-muted"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[14px] font-semibold text-text">
                      {fiche.title}
                    </span>
                    {firstLine(fiche.text) ? (
                      <span className="truncate text-[12.5px] text-muted">
                        {firstLine(fiche.text)}
                      </span>
                    ) : null}
                  </span>
                  <Plus aria-hidden size={17} strokeWidth={2.2} className="shrink-0 text-text" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Sheet>
  );
}

// « Nouvelle fiche » (fiche null) ou « Modifier la fiche ». Fermer ou « Annuler » ramène à la liste.
export function FicheSheet({
  open,
  onClose,
  fiche,
  pending = false,
  onSave,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  fiche: MineFiche | null;
  pending?: boolean;
  onSave: (value: { title: string; text: string; keep: boolean }) => void;
  onDelete: (id: string) => void;
}) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState(false);
  // À chaque ouverture, les champs repartent de la fiche (ajusté pendant le rendu, sans effet).
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    if (open) {
      setTitle(fiche?.title ?? "");
      setText(fiche?.text ?? "");
      setKeep(true);
      setError(false);
    }
  }
  const editing = fiche !== null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? "Modifier la fiche" : "Nouvelle fiche"}
      subtitle={editing ? undefined : "Elle s'imprime telle quelle, sur sa propre page du PDF."}
      footer={
        <DialogFooter
          onCancel={onClose}
          destructive={
            editing ? (
              <button
                type="button"
                onClick={() => onDelete(fiche.id)}
                className={dlgDestructiveLinkClass}
              >
                <Trash2 aria-hidden size={16} strokeWidth={2} />
                Supprimer
              </button>
            ) : undefined
          }
          primary={
            <button type="submit" form={id} disabled={pending} className={dlgPrimaryButtonClass}>
              {editing ? "Enregistrer" : "Ajouter au PDF"}
            </button>
          }
        />
      }
    >
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const value = { title: title.trim(), text: text.replace(/\s+$/, ""), keep };
          if (!value.title && !value.text.trim()) return setError(true);
          onSave(value);
        }}
        className="flex flex-col gap-[18px]"
      >
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-title`} className={dlgLabelClass}>
            Titre
          </label>
          <input
            id={`${id}-title`}
            value={title}
            maxLength={FICHE_LIMITS.title}
            autoComplete="off"
            placeholder="Ex. Avant chaque séance"
            aria-invalid={error || undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              setError(false);
            }}
            className={`${field} h-[50px] md:h-[46px]`}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-text`} className={dlgLabelClass}>
            Texte
          </label>
          <textarea
            id={`${id}-text`}
            value={text}
            rows={8}
            maxLength={FICHE_LIMITS.text}
            placeholder="Conseils, échauffement type, nutrition… Une ligne qui commence par « - » devient une puce."
            aria-invalid={error || undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setError(false);
            }}
            className={`${field} block min-h-[160px] resize-y py-[13px] leading-[1.5]`}
          />
          {error ? (
            <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-alert">
              Écris un titre ou un texte.
            </p>
          ) : null}
        </div>
        {editing ? null : (
          <Checkbox
            checked={keep}
            onChange={(event) => setKeep(event.target.checked)}
            label="Garder dans « Mes fiches » pour d'autres programmes"
          />
        )}
      </form>
    </Sheet>
  );
}
