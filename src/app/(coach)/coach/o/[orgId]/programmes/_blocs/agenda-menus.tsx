"use client";

import {
  ArrowUpDown,
  Bookmark,
  CalendarDays,
  Copy,
  Feather,
  Layers,
  ListOrdered,
  PenLine,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { dlgPrimaryButtonClass } from "@/components/ui/dialog-styles";
import { MoreMenu } from "@/components/ui/more-menu";
import { ActionMenu, DialogFooter, Sheet } from "@/components/ui/overlay";
import {
  EVOLVE_STEPS,
  evolveRows,
  evolveValues,
  evolveWord,
  keyText,
} from "@/domain/training/blocks/evolve";
import { asBlocksContent } from "@/domain/training/blocks/from-v2";
import type { ProgramPlan, Week } from "@/domain/training/program-plan";
import { orderedSessions, sessionDay } from "@/domain/training/scheduling";
import type { Weekday } from "@/domain/training/session-v2";

import { presetClass } from "./field-sheet";

// Les menus de l'agenda (maquette v18 : sesMenuSheet, weekMenuSheet, evolveSheet) : le « ⋯ » d'une
// case, celui d'une semaine, la fenêtre « Faire évoluer à partir d'ici » (aperçu avant d'appliquer) et
// le choix de la place d'une séance dans une semaine « dans l'ordre ». Les gestes eux-mêmes (copier,
// dupliquer…) vivent dans l'éditeur du programme, qui les enregistre.

type Plan = Pick<ProgramPlan, "weeks" | "phases">;

const dayLong: Record<Weekday, string> = {
  mon: "lundi",
  tue: "mardi",
  wed: "mercredi",
  thu: "jeudi",
  fri: "vendredi",
  sat: "samedi",
  sun: "dimanche",
};

// « mardi » d'une séance en jours fixes, sinon null.
function fixedDay(week: Week, key: string): Weekday | null {
  if (week.scheduling !== "fixed") return null;
  const session = week.sessions.find((item) => item.key === key);
  return session ? sessionDay(session) : null;
}

// Le message après « Copier dans les semaines suivantes » (maquette copyall, slotWord).
export function copiedMessage(copied: number, week: Week, key: string): string {
  const day = fixedDay(week, key);
  const name = day ? dayLong[day] : null;
  if (copied === 0) {
    return name
      ? "Les jours suivants sont pleins : rien n'a été copié."
      : "Les semaines suivantes sont pleines : rien n'a été copié.";
  }
  if (copied === 1) {
    return name ? `Séance copiée le ${name} suivant.` : "Séance copiée dans la semaine suivante.";
  }
  return name
    ? `Séance copiée sur les ${copied} ${name}s suivants.`
    : `Séance copiée sur les ${copied} semaines suivantes.`;
}

// --- Le « ⋯ » d'une case -------------------------------------------------------------------------
export function SessionMenu({
  open,
  onClose,
  week,
  sessionKey,
  weeksCount,
  onSaveTemplate,
  onDuplicate,
  onCopyFollowing,
  onMove,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  week: Week | null;
  sessionKey: string | null;
  weeksCount: number;
  onSaveTemplate: () => void;
  onDuplicate: () => void;
  onCopyFollowing: () => void;
  // Jours fixes : « Changer de jour » ; dans l'ordre : « Changer de place ».
  onMove: () => void;
  onRemove: () => void;
}) {
  const list = week ? orderedSessions(week) : [];
  const position = list.findIndex((item) => item.key === sessionKey);
  const session = list[position];
  if (!week || !session) return <ActionMenu open={false} onClose={onClose} title="" items={[]} />;

  const fixed = week.scheduling === "fixed";
  const day = fixed ? sessionDay(session) : null;
  const name = day ? dayLong[day] : "";
  const rest = weeksCount - week.index;
  const next = week.index + 1;
  const later = fixed
    ? rest === 1
      ? `le ${name} de la semaine ${next}`
      : `les ${name}s des semaines ${next} à ${weeksCount}`
    : rest === 1
      ? `semaine ${next}`
      : `semaines ${next} à ${weeksCount}`;
  const where = fixed && name ? name : `séance ${position + 1} sur ${list.length}`;
  const empty = asBlocksContent(session.content).items.length === 0;

  return (
    <ActionMenu
      open={open}
      onClose={onClose}
      title={empty ? "Séance vide" : session.title}
      subtitle={`Semaine ${week.index} · ${where}`}
      items={[
        {
          label: "Enregistrer comme modèle de séance",
          description: "réutilisable dans tous tes programmes",
          icon: Bookmark,
          onSelect: onSaveTemplate,
        },
        {
          label: "Dupliquer la séance",
          description: fixed && name ? `le même jour, ${name}` : "dans cette semaine",
          icon: Copy,
          onSelect: onDuplicate,
        },
        ...(rest > 0
          ? [
              {
                label: "Copier dans les semaines suivantes",
                description: later,
                icon: Layers,
                onSelect: onCopyFollowing,
              },
            ]
          : []),
        // Une séance avec le coach garde son jour (BR-06).
        ...(fixed && session.withCoach
          ? []
          : [
              {
                label: fixed ? "Changer de jour" : "Changer de place",
                description: `dans la semaine ${week.index}`,
                icon: fixed ? CalendarDays : ArrowUpDown,
                onSelect: onMove,
              },
            ]),
        {
          label: "Supprimer la séance",
          icon: Trash2,
          destructive: true,
          onSelect: onRemove,
        },
      ]}
    />
  );
}

// « Changer de place » (dans l'ordre) : la place 1 à N, la sienne cochée.
export function PlaceMenu({
  open,
  onClose,
  week,
  sessionKey,
  onPlace,
}: {
  open: boolean;
  onClose: () => void;
  week: Week | null;
  sessionKey: string | null;
  // `from`, `to` : les places dans la semaine (0, 1…).
  onPlace: (from: number, to: number) => void;
}) {
  const list = week?.sessions ?? [];
  const from = list.findIndex((item) => item.key === sessionKey);
  return (
    <ActionMenu
      open={open && from >= 0}
      onClose={onClose}
      title="Place de la séance"
      subtitle={week ? `Semaine ${week.index} · dans l'ordre` : undefined}
      items={list.map((item, to) => ({
        label: `Séance ${to + 1}`,
        description: to === from ? "sa place actuelle" : `à la place de « ${item.title} »`,
        icon: ListOrdered,
        selected: to === from,
        onSelect: () => {
          if (to !== from) onPlace(from, to);
        },
      }))}
    />
  );
}

// --- Le « ⋯ » d'une semaine ------------------------------------------------------------------------
export function WeekMenu({
  week,
  weeksCount,
  onDuplicate,
  onEvolve,
  onSchedule,
  onLight,
  onRename,
  onRemove,
}: {
  week: Week;
  weeksCount: number;
  onDuplicate: () => void;
  onEvolve: () => void;
  // Jours fixes ⇄ dans l'ordre, par semaine.
  onSchedule: () => void;
  onLight: () => void;
  onRename: () => void;
  onRemove: () => void;
}) {
  return (
    <MoreMenu
      label={`Plus d'actions sur la semaine ${week.index}`}
      title={`Semaine ${week.index}`}
      width={270}
      className="[&>button]:bg-transparent! [&>button]:text-muted! [&>button]:inset-ring-0! lg:[&>button]:size-8!"
      items={[
        { label: "Dupliquer la semaine", icon: Copy, onSelect: onDuplicate },
        // La dernière semaine n'a rien après elle à faire évoluer.
        ...(week.index < weeksCount
          ? [{ label: "Faire évoluer à partir d'ici", icon: TrendingUp, onSelect: onEvolve }]
          : []),
        {
          label: week.light ? "Ce n'est plus une semaine allégée" : "Marquer comme allégée",
          icon: Feather,
          onSelect: onLight,
        },
        { label: "Renommer la semaine", icon: PenLine, onSelect: onRename },
        {
          label: week.scheduling === "fixed" ? "Passer dans l'ordre" : "Passer en jours fixes",
          icon: CalendarDays,
          onSelect: onSchedule,
        },
        { label: "Supprimer la semaine", icon: Trash2, destructive: true, onSelect: onRemove },
      ]}
    />
  );
}

// --- « Faire évoluer à partir d'ici » --------------------------------------------------------------
// Une ligne par séance qui a une valeur clé : son pas (« +1 chaque semaine »…) et l'aperçu semaine par
// semaine (« S1 6 × · S2 7 × · … »). Les semaines allégées redescendent si la case est cochée.
export function EvolveSheet({
  open,
  onClose,
  plan,
  weekIndex,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  plan: Plan;
  weekIndex: number;
  onApply: (increments: Record<string, number>, lightOn: boolean) => void;
}) {
  const [steps, setSteps] = useState<Record<string, number>>({});
  const [lightOn, setLightOn] = useState(true);
  // À chaque ouverture, les choix repartent du pas par défaut (ajusté pendant le rendu, sans effet).
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    if (open) {
      setSteps({});
      setLightOn(true);
    }
  }

  const rows = open ? evolveRows(plan, weekIndex) : [];
  const from = plan.weeks.findIndex((week) => week.index === weekIndex);
  const lights = plan.weeks.map((week) => week.light);
  const lightWeeks = plan.weeks.filter((week) => week.light).map((week) => `S${week.index}`);
  const stepOf = (key: string, kind: keyof typeof EVOLVE_STEPS) =>
    steps[key] ?? EVOLVE_STEPS[kind][1]!.value;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Faire évoluer à partir de la semaine ${weekIndex}`}
      subtitle="Tu vois le résultat avant d'appliquer. Une séance renommée n'est pas touchée."
      footer={
        rows.length > 0 ? (
          <DialogFooter
            onCancel={onClose}
            primary={
              <button
                type="button"
                onClick={() =>
                  onApply(
                    Object.fromEntries(
                      rows.map((row) => [row.session.key, stepOf(row.session.key, row.key.kind)]),
                    ),
                    lightOn,
                  )
                }
                className={dlgPrimaryButtonClass}
              >
                Appliquer
              </button>
            }
          />
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <p className="text-[14px] leading-[1.5] text-muted">
          Rien à faire évoluer dans cette semaine : écris d&apos;abord ses séances.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {rows.map(({ session, key }) => {
            const step = stepOf(session.key, key.kind);
            const values = evolveValues(key.value, key.kind, step, lights, from, lightOn);
            const preview = values
              .map((value, i) =>
                value === null ? null : `S${i + 1} ${keyText(key.kind, value, key.format)}`,
              )
              .filter(Boolean)
              .join(" · ");
            return (
              <section
                key={session.key}
                aria-label={session.title}
                className="flex flex-col gap-2.5"
              >
                <p className="flex items-baseline gap-2">
                  <strong className="text-[15px] font-semibold text-text">{session.title}</strong>
                  <span className="text-[13px] text-muted">{evolveWord[key.kind]}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {EVOLVE_STEPS[key.kind].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={option.value === step}
                      onClick={() =>
                        setSteps((current) => ({ ...current, [session.key]: option.value }))
                      }
                      className={presetClass}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="text-[13px] leading-[1.5] text-pretty text-text-2">{preview}</p>
              </section>
            );
          })}
          <Checkbox
            checked={lightOn}
            onChange={(event) => setLightOn(event.target.checked)}
            label={`Alléger les semaines marquées « allégée »${
              lightWeeks.length ? ` (${lightWeeks.join(", ")})` : ""
            }`}
          />
        </div>
      )}
    </Sheet>
  );
}
