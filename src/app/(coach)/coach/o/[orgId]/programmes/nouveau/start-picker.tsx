"use client";

import { Check, Search } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { dlgInputClass } from "@/components/ui/dialog-styles";
import { Sheet } from "@/components/ui/overlay";
import { SelectField } from "@/components/ui/select-field";
import type { StartOption } from "@/features/programs/start";

// La fenêtre « Un modèle de programme » du Départ (10/12, point 9) : un menu (Tous, Mes modèles,
// Modèles Coory et, quand le sportif est connu, « Programmes de Prénom »), une recherche, puis les
// choix en lignes de 56 px. Toucher une ligne la choisit et referme la fenêtre ; la ligne choisie est
// sur fond jaune (bg-selected, D-71) avec une coche.

export type StartFilter = "all" | "mine" | "coory" | "copies";

// « d'Inès », « de Léa » : l'élision devant une voyelle.
export function ofName(firstName: string): string {
  return /^[aeiouyàâäéèêëîïôöùûü]/i.test(firstName) ? `d'${firstName}` : `de ${firstName}`;
}

// La petite ligne d'un choix : « Modèle Coory », « Mon modèle », « Programme d'Inès ».
export function originOf(option: StartOption, athleteFirstName: string | null): string {
  if (option.from === "copy" && athleteFirstName) return `Programme ${ofName(athleteFirstName)}`;
  return option.origin;
}

// Recherche sans accents ni majuscules (« 10 KM » trouve « Préparation 10 km »).
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function StartPicker({
  open,
  onClose,
  options,
  athleteFirstName,
  chosen,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  options: StartOption[];
  // Le prénom du sportif connu : ajoute « Programmes de Prénom » au menu.
  athleteFirstName: string | null;
  // L'id choisi (ou "blank").
  chosen: string;
  onChoose: (id: string) => void;
}) {
  const [filter, setFilter] = useState<StartFilter>("all");
  const [query, setQuery] = useState("");
  const searchId = useId();
  const wanted = fold(query.trim());
  const shown = useMemo(
    () =>
      options.filter((option) => {
        if (filter === "mine" && option.from !== "mine") return false;
        if (filter === "coory" && option.from !== "coory") return false;
        if (filter === "copies" && option.from !== "copy") return false;
        return wanted === "" || fold(option.title).includes(wanted);
      }),
    [options, filter, wanted],
  );
  // Une liste vide dit pourquoi, et quoi faire.
  const empty =
    wanted !== ""
      ? `Aucun modèle ne correspond à « ${query.trim()} ».`
      : filter === "mine"
        ? "Tu n'as pas encore de modèle à toi : enregistre un programme comme modèle depuis son « ⋯ »."
        : filter === "copies" && athleteFirstName
          ? `${athleteFirstName} n'a pas encore de programme.`
          : "Aucun modèle pour l'instant.";

  return (
    <Sheet open={open} onClose={onClose} title="Un modèle de programme" tall>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-[200px_minmax(0,1fr)]">
        <SelectField
          aria-label="Afficher"
          value={filter}
          onChange={(event) => setFilter(event.target.value as StartFilter)}
        >
          <option value="all">Tous</option>
          <option value="mine">Mes modèles</option>
          <option value="coory">Modèles Coory</option>
          {athleteFirstName ? (
            <option value="copies">Programmes {ofName(athleteFirstName)}</option>
          ) : null}
        </SelectField>
        <label htmlFor={searchId} className="relative flex items-center">
          <span className="sr-only">Rechercher un modèle</span>
          <Search
            aria-hidden
            size={16}
            strokeWidth={2}
            className="pointer-events-none absolute left-3.5 text-muted"
          />
          <input
            id={searchId}
            type="search"
            value={query}
            placeholder="Rechercher un modèle"
            onChange={(event) => setQuery(event.target.value)}
            className={`${dlgInputClass} h-11 pl-10 md:h-11`}
          />
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-[13px] px-3.5 py-4 text-[13.5px] leading-[1.45] text-muted inset-ring inset-ring-field-ring">
          {empty}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-[13px] p-0 inset-ring inset-ring-field-ring">
          {shown.map((option) => {
            const selected = option.id === chosen;
            return (
              <li key={option.id} className="border-b border-dlg-divider last:border-b-0">
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onChoose(option.id)}
                  className={`flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left transition-colors duration-150 ${
                    selected ? "bg-selected" : "hover:bg-selected-hover"
                  }`}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="line-clamp-2 text-[14.5px] leading-[1.3] font-semibold text-text">
                      {option.title}
                    </span>
                    <span className="truncate text-[12.5px] leading-[1.35] text-muted">
                      {originOf(option, athleteFirstName)} · {option.detail}
                    </span>
                  </span>
                  {selected ? (
                    <Check
                      aria-hidden
                      size={18}
                      strokeWidth={2.2}
                      className="shrink-0 text-violet-text"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
