"use client";

import { Plus, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { dlgInputClass, dlgPrimaryButtonClass } from "@/components/ui/dialog-styles";
import { DialogFooter, Sheet } from "@/components/ui/overlay";
import type { PickedExercise } from "@/domain/training/blocks/factory";
import type { LibraryChoice } from "@/features/programs/library-choices";

// Choisir un exercice dans la Bibliothèque : un seul (renommer, relier) ou plusieurs (ajouter des
// exercices, un superset, un circuit…). Un nom absent de la Bibliothèque s'ajoute tel quel.
// Déplacé depuis l'ancien éditeur Musculation (retiré à la tranche 2) pour l'éditeur en blocs.

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

type Chosen = PickedExercise & { key: string };

export function ExercisePickerSheet({
  open,
  onClose,
  title,
  subtitle,
  library,
  multiple,
  minimum = multiple ? 2 : 1,
  submitLabel = (count) =>
    count >= minimum ? `Créer le superset (${count})` : "Créer le superset",
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  library: LibraryChoice[];
  multiple: boolean;
  // Plusieurs : le nombre d'exercices à choisir avant de valider (2 pour un superset).
  minimum?: number;
  submitLabel?: (count: number) => string;
  onPick: (picked: PickedExercise[]) => void;
}) {
  const searchId = useId();
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  // Ordinateur : on tape tout de suite ; téléphone : pas de clavier par-dessus la liste à l'ouverture.
  useEffect(() => {
    if (!open || !window.matchMedia("(min-width: 1024px)").matches) return;
    const timer = window.setTimeout(() => search.current?.focus(), 80);
    return () => window.clearTimeout(timer);
  }, [open]);
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    if (open) {
      setQuery("");
      setChosen([]);
    }
  }
  const needle = normalize(query.trim());
  // Mot par mot, comme la Bibliothèque : « squat goblet » trouve « Goblet squat ».
  const words = needle.split(/\s+/).filter(Boolean);
  const results = (
    words.length
      ? library.filter((item) => words.every((word) => item.search.includes(word)))
      : library
  ).slice(0, 60);
  const free = query.trim().slice(0, 80);
  const toggle = (entry: Chosen) =>
    setChosen((current) =>
      current.some((item) => item.key === entry.key)
        ? current.filter((item) => item.key !== entry.key)
        : current.length < 6
          ? [...current, entry]
          : current,
    );
  const pick = (item: LibraryChoice) => {
    const entry = { key: item.id, exerciseId: item.id, name: item.name, timed: item.timed };
    if (!multiple) return onPick([{ exerciseId: item.id, name: item.name, timed: item.timed }]);
    toggle(entry);
  };
  const pickFree = () => {
    if (!multiple) return onPick([{ name: free }]);
    toggle({ key: `libre:${normalize(free)}`, name: free });
    setQuery("");
  };
  const freeChosen = chosen.filter((item) => item.exerciseId === undefined);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        subtitle ??
        (multiple
          ? "Choisis au moins deux exercices, dans l'ordre où ils s'enchaînent."
          : undefined)
      }
      tall
      footer={
        multiple ? (
          <DialogFooter
            onCancel={onClose}
            primary={
              <button
                type="button"
                disabled={chosen.length < minimum}
                onClick={() =>
                  onPick(
                    chosen.map((item) => ({
                      ...(item.exerciseId ? { exerciseId: item.exerciseId } : {}),
                      name: item.name,
                      ...(item.timed ? { timed: true } : {}),
                    })),
                  )
                }
                className={dlgPrimaryButtonClass}
              >
                {submitLabel(chosen.length)}
              </button>
            }
          />
        ) : undefined
      }
    >
      <label htmlFor={searchId} className="relative flex items-center">
        <span className="sr-only">Rechercher un exercice</span>
        <Search
          aria-hidden
          size={16}
          strokeWidth={2}
          className="pointer-events-none absolute left-3.5 text-muted"
        />
        <input
          id={searchId}
          ref={search}
          type="search"
          value={query}
          placeholder="Rechercher un exercice"
          onChange={(event) => setQuery(event.target.value)}
          className={`${dlgInputClass} pl-10`}
        />
      </label>
      {freeChosen.length > 0 ? (
        <p className="text-[13px] leading-[1.45] text-muted">
          Sans fiche : {freeChosen.map((item) => item.name).join(", ")}
        </p>
      ) : null}
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-[13px] p-0 inset-ring inset-ring-field-ring">
        {results.map((item) => {
          const selected = chosen.some((entry) => entry.key === item.id);
          return (
            <li key={item.id} className="border-b border-dlg-divider last:border-b-0">
              {multiple ? (
                <div className="px-3.5 py-1.5">
                  <Checkbox
                    checked={selected}
                    onChange={() => pick(item)}
                    label={
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[14.5px] font-semibold text-text">
                          {item.name}
                        </span>
                        <span className="truncate text-[12.5px] text-muted">{item.meta}</span>
                      </span>
                    }
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => pick(item)}
                  className="flex min-h-[54px] w-full flex-col justify-center px-3.5 py-2 text-left transition-colors duration-150 hover:bg-surface-2"
                >
                  <span className="truncate text-[14.5px] font-semibold text-text">
                    {item.name}
                  </span>
                  <span className="truncate text-[12.5px] text-muted">{item.meta}</span>
                </button>
              )}
            </li>
          );
        })}
        {results.length === 0 ? (
          <li className="px-3.5 py-4 text-[13.5px] text-muted">
            Aucun exercice de la Bibliothèque ne correspond.
          </li>
        ) : null}
      </ul>
      {free ? (
        <button
          type="button"
          onClick={pickFree}
          className="flex min-h-11 items-center gap-2 self-start rounded-[11px] px-1 text-[13.5px] font-medium text-violet-text"
        >
          <Plus aria-hidden size={14} strokeWidth={2} />
          Ajouter « {free} » sans fiche
        </button>
      ) : null}
    </Sheet>
  );
}
