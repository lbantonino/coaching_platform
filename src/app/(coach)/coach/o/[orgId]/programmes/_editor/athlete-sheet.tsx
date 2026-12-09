"use client";

import { ChevronDown, Plus, Search, User } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Sheet } from "@/components/ui/overlay";
import { quickAthleteName } from "@/features/athletes/quick-name";
import type { AthleteChoice } from "@/features/programs/athlete-choices";

// « Pour qui ? » et « Publier pour qui ? » (tranche 5, maquette v18) : la liste des sportifs (initiales,
// nom, repères), « Pas de sportif » quand il est permis, et « Nouveau sportif « {nom tapé} » » : un
// seul mot = le prénom, deux mots ou plus = prénom puis nom (règle d'Antonino du 24/11/2026). Le champ
// sert à la fois à chercher et à écrire le nom d'un nouveau sportif.

export type AthletePick =
  { kind: "athlete"; athlete: AthleteChoice } | { kind: "none" } | { kind: "new"; name: string };

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

const row =
  "flex min-h-[56px] w-full items-center gap-3 rounded-[12px] px-2.5 py-2 text-left transition-[background-color,scale] duration-150 enabled:hover:bg-surface-2 enabled:active:scale-[0.99] disabled:cursor-not-allowed aria-pressed:bg-violet-soft";

export function AthleteSheet({
  open,
  onClose,
  athletes,
  current,
  onPick,
  title,
  subtitle,
  allowNone,
  footer,
  pending = false,
  error = null,
}: {
  open: boolean;
  onClose: () => void;
  athletes: AthleteChoice[];
  current: string | null;
  onPick: (pick: AthletePick) => void;
  title: string;
  subtitle: string;
  allowNone: boolean;
  footer?: ReactNode;
  pending?: boolean;
  error?: string | null;
}) {
  const [query, setQuery] = useState("");
  // À chaque ouverture, la recherche repart de zéro (ajusté pendant le rendu, sans effet).
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    if (open) setQuery("");
  }
  const text = plain(query);
  const list = athletes
    .filter((athlete) => !text || plain(athlete.name).includes(text))
    // Le sportif choisi reste en tête.
    .sort((a, b) => Number(b.id === current) - Number(a.id === current));
  const named = quickAthleteName(query);

  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle={subtitle} footer={footer}>
      <label className="flex h-[46px] shrink-0 items-center gap-2.5 rounded-[12px] bg-field px-3.5 text-muted inset-ring inset-ring-field-ring focus-within:inset-ring-[1.5px] focus-within:inset-ring-violet">
        <Search aria-hidden size={17} strokeWidth={2} className="shrink-0" />
        <span className="sr-only">Rechercher un sportif, ou écrire le nom d&apos;un nouveau</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Rechercher, ou écrire un nouveau nom"
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-text outline-none placeholder:text-faint lg:text-[15px]"
        />
      </label>
      <div className="-mx-2.5 flex flex-col gap-0.5">
        {list.map((athlete) => (
          <button
            key={athlete.id}
            type="button"
            disabled={pending}
            aria-pressed={athlete.id === current}
            onClick={() => onPick({ kind: "athlete", athlete })}
            className={row}
          >
            <Avatar name={athlete.name} photoPath={athlete.photoPath} size="sm" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-[14.5px] leading-[normal] font-semibold text-text">
                {athlete.name}
              </span>
              {athlete.detail ? (
                <span className="truncate text-[12.5px] leading-[normal] text-muted">
                  {athlete.detail}
                </span>
              ) : null}
            </span>
          </button>
        ))}
        {text && list.length === 0 ? (
          <p className="px-2.5 py-2 text-[13.5px] text-muted">Aucun sportif à ce nom.</p>
        ) : null}
        {text ? (
          <button
            type="button"
            disabled={pending || !named.ok}
            onClick={() => onPick({ kind: "new", name: query.trim() })}
            className={row}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-violet-text">
              <Plus aria-hidden size={17} strokeWidth={2.2} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-[14.5px] leading-[normal] font-semibold text-text">
                Nouveau sportif « {query.trim()} »
              </span>
              <span className="truncate text-[12.5px] leading-[normal] text-muted">
                {named.ok
                  ? `Prénom : ${named.firstName}${named.lastName ? ` · Nom : ${named.lastName}` : ""}`
                  : named.error}
              </span>
            </span>
          </button>
        ) : null}
        {allowNone ? (
          <button
            type="button"
            disabled={pending}
            aria-pressed={current === null}
            onClick={() => onPick({ kind: "none" })}
            className={row}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-chip text-text-2">
              <User aria-hidden size={17} strokeWidth={2} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[14.5px] leading-[normal] font-semibold text-text">
                Pas de sportif
              </span>
              <span className="text-[12.5px] leading-[normal] text-muted">
                Pour un modèle, ou pour choisir plus tard
              </span>
            </span>
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-[13.5px] font-medium text-alert">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}

// Le champ « Pour qui ? » de l'en-tête (maquette v18) : le sportif choisi, ou « facultatif ».
export function AthleteField({
  name,
  onOpen,
  phone,
}: {
  name: string | null;
  onOpen: () => void;
  phone: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`inline-flex max-w-full min-w-0 items-center gap-1.5 bg-field text-left font-semibold whitespace-nowrap text-text inset-ring inset-ring-field-ring transition-[scale,box-shadow] duration-150 hover:inset-ring-violet-ring active:scale-[0.98] ${
        phone
          ? "h-11 w-full rounded-[12px] px-3.5 text-[14.5px]"
          : "h-8 rounded-[9px] px-2.5 text-[13px] max-lg:hidden"
      }`}
    >
      <User aria-hidden size={phone ? 16 : 14} strokeWidth={2} className="shrink-0 text-muted" />
      <span className="shrink-0 text-[11.5px] font-semibold text-faint">Pour qui ?</span>
      <span className={`min-w-0 truncate ${name ? "" : "font-medium text-faint"}`}>
        {name ?? "facultatif"}
      </span>
      <ChevronDown
        aria-hidden
        size={phone ? 16 : 14}
        strokeWidth={2}
        className={`shrink-0 text-muted ${phone ? "ml-auto" : ""}`}
      />
    </button>
  );
}
