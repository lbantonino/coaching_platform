"use client";

import {
  Dumbbell,
  Flame,
  Link2,
  Pause,
  Plus,
  Repeat,
  RotateCw,
  StickyNote,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { dlgInputClass, dlgSecondaryButtonClass } from "@/components/ui/dialog-styles";
import { Sheet } from "@/components/ui/overlay";
import {
  INSERTS,
  SPORT_CHOICES,
  stationStep,
  type InsertKind,
} from "@/domain/training/blocks/factory";
import { loadHint, type AthleteValues } from "@/domain/training/blocks/hints";
import type { Sport } from "@/domain/training/blocks/schema";
import { formatDistance } from "@/domain/training/blocks/text";
import { hyroxStationLabels } from "@/domain/training/hyrox-official";
import {
  HYROX_STATIONS,
  type HyroxDivision,
  type HyroxStation,
} from "@/domain/training/session-ids";

// « Plus de blocs » (maquette insertSheet, onglet Blocs) : tous les blocs à ajouter, les 8 stations
// Hyrox avec leur volume et leur charge officiels (celle du sportif quand on la connaît), puis un
// autre sport (les huit disciplines, ou un nom écrit à la main : « Padel »). Les modèles et l'aide
// à l'écriture arrivent avec la tranche 3.

const ICONS: Record<string, LucideIcon> = {
  plus: Plus,
  flame: Flame,
  pause: Pause,
  repeat: Repeat,
  dumbbell: Dumbbell,
  "link-2": Link2,
  "rotate-cw": RotateCw,
  timer: Timer,
  "sticky-note": StickyNote,
};

const tileClass =
  "flex min-h-[64px] min-w-0 flex-col items-start justify-center gap-0.5 rounded-[12px] border border-dlg-border bg-dlg px-3 py-2.5 text-left transition-[background-color,scale] duration-150 hover:bg-dlg-tile active:scale-[0.98]";
const sportClass =
  "inline-flex h-11 shrink-0 items-center rounded-[10px] border border-dlg-border bg-dlg px-3.5 text-[14px] leading-[normal] font-semibold whitespace-nowrap text-text transition-[background-color,scale] duration-150 hover:bg-dlg-tile active:scale-[0.97] md:h-[38px]";

// « 50 m · 152 kg » ; sans catégorie connue : « 50 m · charge officielle ».
function stationLine(
  station: HyroxStation,
  athlete: AthleteValues | null,
  division?: HyroxDivision,
): string {
  const step = stationStep(station);
  const measure =
    step.measure.type === "reps"
      ? `${step.measure.reps} reps`
      : step.measure.type === "distance"
        ? formatDistance(step.measure.meters)
        : "";
  const load = step.load ? (loadHint(step, athlete, division) ?? "charge officielle") : null;
  return [measure, load].filter(Boolean).join(" · ");
}

function SectionTitle({ children }: { children: string }) {
  return (
    <h3 className="pt-1 text-[13.5px] leading-[normal] font-semibold text-text">{children}</h3>
  );
}

export function InsertSheet({
  open,
  onClose,
  where,
  athlete,
  hyroxDivision,
  onInsert,
  onStation,
  onSport,
}: {
  open: boolean;
  onClose: () => void;
  // « Dans « Répéter × 4 » » quand les ajouts vont dans un groupe.
  where?: string;
  athlete: AthleteValues | null;
  hyroxDivision?: HyroxDivision;
  onInsert: (kind: InsertKind) => void;
  onStation: (station: HyroxStation) => void;
  onSport: (sport: Sport, name?: string) => void;
}) {
  const [name, setName] = useState("");
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    if (open) setName("");
  }
  const nameId = useId();
  const addOther = (event: FormEvent) => {
    event.preventDefault();
    const sport = name.trim();
    if (sport) onSport("other", sport.slice(0, 40));
  };

  return (
    <Sheet open={open} onClose={onClose} title="Ajouter à la séance" subtitle={where} tall>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {INSERTS.map((insert) => {
          const Icon = ICONS[insert.icon] ?? Plus;
          return (
            <button
              key={insert.kind}
              type="button"
              onClick={() => onInsert(insert.kind)}
              className={tileClass}
            >
              <span className="inline-flex items-center gap-1.5 text-[14.5px] leading-[1.3] font-semibold text-text">
                <Icon aria-hidden size={16} strokeWidth={2} className="shrink-0 text-muted" />
                {insert.label}
              </span>
              <span className="text-[12.5px] leading-[1.35] text-muted">{insert.description}</span>
            </button>
          );
        })}
      </div>

      <SectionTitle>Stations Hyrox, volume et charge officiels</SectionTitle>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {HYROX_STATIONS.map((station) => (
          <button
            key={station}
            type="button"
            onClick={() => onStation(station)}
            className={tileClass}
          >
            <span className="text-[14.5px] leading-[1.3] font-semibold text-text">
              {hyroxStationLabels[station]}
            </span>
            <span className="text-[12.5px] leading-[1.35] text-muted tabular-nums">
              {stationLine(station, athlete, hyroxDivision)}
            </span>
          </button>
        ))}
      </div>

      <SectionTitle>Autre sport</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {SPORT_CHOICES.map((choice) => (
          <button
            key={choice.sport}
            type="button"
            onClick={() => onSport(choice.sport)}
            className={sportClass}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <form onSubmit={addOther} className="flex items-center gap-2">
        <label htmlFor={nameId} className="sr-only">
          Nom d&apos;un autre sport
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Un autre sport, ex. Padel"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={40}
          className={dlgInputClass}
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className={`${dlgSecondaryButtonClass} disabled:opacity-50`}
        >
          <Plus aria-hidden size={16} strokeWidth={2} />
          Ajouter
        </button>
      </form>
    </Sheet>
  );
}
