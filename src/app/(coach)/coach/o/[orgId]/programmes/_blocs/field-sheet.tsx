"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import {
  dlgErrorClass,
  dlgInputClass,
  dlgPrimaryButtonClass,
  dlgSegmentOptionClass,
  dlgTextareaClass,
} from "@/components/ui/dialog-styles";
import { DialogBody, DialogFooter, Sheet } from "@/components/ui/overlay";
import type { FieldSpec } from "@/domain/training/blocks/fields";

// La fiche d'une valeur (maquette v12-v15, editSheet) : son titre, ses modes (Allure, Zone, % VMA…),
// un champ (texte, nombre avec − et +, zone de texte), des choix rapides en rectangles, puis
// « Annuler » / « OK ». Entrée valide ; une saisie incomprise laisse la fiche ouverte avec son message.
// Un choix rapide s'applique tout de suite. Les modes sans saisie (Aucune, Poids du corps, Charge
// officielle, Libre) s'appliquent avec « Appliquer ». Une fiche de choix seuls (catégorie Hyrox de la
// séance) n'a ni champ ni pied : toucher un choix l'applique, la croix ferme.

const DIRECT_TEXT: Record<string, string> = {
  Libre: "L'étape se termine quand le sportif appuie sur le bouton tour.",
  "Charge officielle": "La charge suit la catégorie Hyrox de la séance, sinon celle du sportif.",
};

// Choix rapide : rectangle à filet (jamais de capsule), choisi = teinte de l'accent du kit.
export const presetClass =
  "inline-flex h-11 shrink-0 items-center rounded-[10px] border border-dlg-border bg-dlg px-3.5 text-[14px] leading-[normal] font-semibold whitespace-nowrap text-text transition-[background-color,border-color,scale] duration-150 hover:bg-dlg-tile active:scale-[0.97] aria-pressed:border-dlg-chip-line aria-pressed:bg-dlg-accent-tile aria-pressed:text-dlg-accent-ink md:h-[38px]";

const stepButtonClass =
  "grid size-[50px] shrink-0 place-items-center rounded-[12px] border border-dlg-border bg-dlg text-text transition-[background-color,scale] duration-150 hover:bg-dlg-tile active:scale-[0.95] md:size-[46px]";

export type FieldSheetProps = {
  open: boolean;
  spec: FieldSpec | null;
  // Change à chaque ouverture et à chaque mode : la saisie repart de la valeur du bloc.
  formKey: string;
  error: string | null;
  onMode: (mode: string) => void;
  onSubmit: (raw: string) => void;
  onClose: () => void;
};

export function FieldSheet({
  open,
  spec,
  formKey,
  error,
  onMode,
  onSubmit,
  onClose,
}: FieldSheetProps) {
  return (
    <Sheet
      open={open && spec !== null}
      onClose={onClose}
      title={spec?.title ?? ""}
      subtitle={spec?.sub}
      bare
    >
      {spec ? (
        <FieldForm
          key={formKey}
          spec={spec}
          error={error}
          onMode={onMode}
          onSubmit={onSubmit}
          onClose={onClose}
        />
      ) : null}
    </Sheet>
  );
}

function FieldForm({
  spec,
  error,
  onMode,
  onSubmit,
  onClose,
}: Omit<FieldSheetProps, "open" | "spec" | "formKey"> & { spec: FieldSpec }) {
  const [value, setValue] = useState(spec.value);
  const formId = useId();
  const errorId = useId();
  const direct = spec.input === "none";
  const choices = spec.input === "choices";
  // Le nom du champ : sa valeur (« Allure », « Zone ») quand la fiche a des modes, sinon son titre.
  const fieldLabel =
    spec.mode && spec.input !== "none" ? `${spec.title} : ${spec.mode}` : spec.title;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(direct ? "" : value);
  };
  const stepBy = (delta: number) => {
    const current = Number.parseInt(value, 10);
    const next = Math.max(1, (Number.isFinite(current) ? current : 0) + delta);
    setValue(String(next));
  };
  const invalid = error ? { "aria-invalid": true, "aria-describedby": errorId } : {};

  return (
    <>
      <DialogBody>
        <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {spec.modes && spec.modes.length > 1 ? (
            <div className="-mx-0.5 overflow-x-auto p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div
                role="radiogroup"
                aria-label="Type de valeur"
                className="inline-grid min-w-full auto-cols-auto grid-flow-col gap-1 rounded-[13px] bg-dlg-segment p-1"
              >
                {spec.modes.map((mode) => (
                  <label key={mode} className={dlgSegmentOptionClass}>
                    <input
                      type="radio"
                      name={`${formId}-mode`}
                      value={mode}
                      checked={mode === spec.mode}
                      onChange={() => onMode(mode)}
                      className="sr-only"
                    />
                    {mode}
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {direct ? (
            <p className="text-[14px] leading-[1.5] text-pretty text-muted">
              {DIRECT_TEXT[spec.mode ?? ""] ?? "Valide pour appliquer."}
            </p>
          ) : choices ? null : spec.input === "textarea" ? (
            <textarea
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={spec.placeholder}
              aria-label={fieldLabel}
              rows={6}
              className={dlgTextareaClass}
              {...invalid}
            />
          ) : spec.stepper ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => stepBy(-1)}
                aria-label="Un de moins"
                className={stepButtonClass}
              >
                <Minus aria-hidden size={18} strokeWidth={2} />
              </button>
              <input
                value={value}
                onChange={(event) => setValue(event.target.value)}
                inputMode="numeric"
                autoComplete="off"
                aria-label={fieldLabel}
                className={`${dlgInputClass} text-center`}
                {...invalid}
              />
              <button
                type="button"
                onClick={() => stepBy(1)}
                aria-label="Un de plus"
                className={stepButtonClass}
              >
                <Plus aria-hidden size={18} strokeWidth={2} />
              </button>
            </div>
          ) : (
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={spec.placeholder}
              inputMode={spec.input === "number" ? "numeric" : "text"}
              autoComplete="off"
              enterKeyHint="done"
              aria-label={fieldLabel}
              className={dlgInputClass}
              {...invalid}
            />
          )}

          {error ? (
            <p id={errorId} role="alert" className={dlgErrorClass}>
              {error}
            </p>
          ) : null}

          {!direct && spec.presets.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {spec.presets.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={preset.value === (spec.current ?? spec.value)}
                  onClick={() => onSubmit(preset.value)}
                  className={presetClass}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          ) : null}
        </form>
      </DialogBody>
      {choices ? null : (
        <DialogFooter
          onCancel={onClose}
          primary={
            <button type="submit" form={formId} className={dlgPrimaryButtonClass}>
              {direct ? "Appliquer" : "OK"}
            </button>
          }
        />
      )}
    </>
  );
}
