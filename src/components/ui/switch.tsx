"use client";

import type { ReactNode } from "react";

// Interrupteur des maquettes « Programmes » (D-156) : « Inès peut déplacer la séance », objectif de
// course dans l'assistant. Piste 44 × 26, rayon 13 ; bouton rond de 20 px à 3 px du bord. Allumé : piste
// encre (l'action principale, blanche en sombre) et bouton clair (noir en sombre). Éteint (non dessiné,
// PROPOSÉ) : la piste grise et le bouton blanc des Paramètres, à gauche. Toute la ligne est cliquable ;
// une case à cocher native au rôle « switch » porte l'état.
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className = "",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  // Précision sous le libellé (« Dans la même semaine. Tu reçois une notification. »).
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={`flex min-h-11 items-center gap-3 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${className}`}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14px] leading-[1.3] font-semibold text-text lg:text-[13.5px]">
          {label}
        </span>
        {description ? (
          <span className="text-[12.5px] leading-[1.4] text-muted lg:text-[12px]">
            {description}
          </span>
        ) : null}
      </span>
      <SwitchTrack checked={checked} disabled={disabled} onChange={onChange} />
    </label>
  );
}

// La piste seule, quand le libellé n'est pas à côté (ligne des « Fiches du PDF » : un bouton « Modifier »
// entre le titre et l'interrupteur). `label` : le nom lu par les lecteurs d'écran. Cible de 44 px.
export function SwitchControl({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    // La case elle-même déborde de la piste (44 × 44) : c'est elle qu'on touche, sans calque par-dessus.
    <span
      className={`inline-flex shrink-0 items-center ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <SwitchTrack checked={checked} disabled={disabled} onChange={onChange} label={label} hitbox />
    </span>
  );
}

function SwitchTrack({
  checked,
  onChange,
  disabled,
  label,
  hitbox = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
  label?: string;
  // La case couvre 44 px de haut (9 px de part et d'autre de la piste de 26 px).
  hitbox?: boolean;
}) {
  return (
    <span
      className={`relative h-[26px] w-11 shrink-0 rounded-[13px] transition-colors duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-violet ${
        checked ? "bg-cta" : "bg-dlg-check-line"
      }`}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className={`absolute m-0 cursor-[inherit] appearance-none rounded-[13px] opacity-0 ${
          hitbox ? "inset-x-0 -inset-y-[9px]" : "inset-0 size-full"
        }`}
      />
      <span
        aria-hidden
        className={`pointer-events-none absolute top-[3px] left-[3px] size-5 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-200 ease-out motion-reduce:transition-none ${
          checked ? "translate-x-[18px] bg-on-cta" : "bg-white"
        }`}
      />
    </span>
  );
}
