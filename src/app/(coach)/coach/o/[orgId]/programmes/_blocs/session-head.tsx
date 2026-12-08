"use client";

import {
  Activity,
  Bike,
  ChevronDown,
  Dumbbell,
  Footprints,
  PenLine,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { RunnerIcon } from "@/components/ui/kit-icons";
import { sessionTotalsText } from "@/domain/training/blocks/hints";
import { sportLabels, type SessionContentV3, type Sport } from "@/domain/training/blocks/schema";
import { disciplineStyles } from "@/domain/training/discipline";
import { hyroxDivisionLabels } from "@/domain/training/hyrox-official";

import { InlineTitle } from "../_session/inline-title";

// La tête d'une séance en blocs (maquette v18, sesHeadHtml) : le nom (un clic le renomme sur place,
// le crayon ouvre sa fiche), puis une ligne de champs : la discipline (teintée à sa couleur), les
// charges d'une séance Hyrox, et les totaux en petit. Les actions (« ⋯ », « Terminer ») à droite du
// nom : la ligne des champs garde toute la largeur (sur téléphone, les totaux restent à côté).

export type SessionField = "title" | "sport" | "division";

// Icônes de la maquette : Vélo, Natation, Marche ont la leur ; les autres sports, « activity ».
const SPORT_ICONS: Record<Sport, LucideIcon> = {
  running: RunnerIcon,
  strength: Dumbbell,
  hyrox: Zap,
  cycling: Bike,
  swimming: Waves,
  rope: Activity,
  mobility: Activity,
  walking: Footprints,
  other: Activity,
};

// Teinte du champ de la discipline, comme les barres des lignes : course (et marche) en bleu,
// musculation en rouge, Hyrox en jaune, les autres sports en gris (maquette .d-other : un voile).
function sportTone(sport: Sport): string {
  if (sport === "running" || sport === "walking") {
    return `${disciplineStyles.running.tint} ${disciplineStyles.running.text}`;
  }
  if (sport === "strength" || sport === "hyrox") {
    return `${disciplineStyles[sport].tint} ${disciplineStyles[sport].text}`;
  }
  return "bg-line text-text-2";
}

// « Running », « Vélo », ou le nom écrit à la main (« Padel »).
export function sportText(content: SessionContentV3): string {
  return content.sport === "other"
    ? (content.sportName ?? sportLabels.other)
    : sportLabels[content.sport];
}

// Champ de la tête (.fld.big) : 38 px sur ordinateur, 44 px au doigt. Interligne 1,25 : le texte
// tronqué garde ses jambages (« Running », « du sportif »).
const fieldClass =
  "inline-flex h-11 max-w-full min-w-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[14px] leading-[1.25] font-semibold whitespace-nowrap lg:h-[38px]";
const pressableClass =
  "transition-[box-shadow,scale] duration-150 hover:inset-ring hover:inset-ring-violet-ring active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet";
const titleClass =
  "min-w-0 text-[21px] leading-[1.2] font-bold tracking-[-0.02em] [overflow-wrap:anywhere] text-text";

export function SessionHead({
  title,
  content,
  durationMinutes,
  readOnly,
  onRename,
  onEdit,
  actions,
  status,
}: {
  title: string;
  content: SessionContentV3;
  durationMinutes: number;
  readOnly: boolean;
  onRename: (title: string) => void;
  onEdit: (field: SessionField) => void;
  actions?: ReactNode;
  // Sous les champs : l'état de l'enregistrement (téléphone).
  status?: ReactNode;
}) {
  const Icon = SPORT_ICONS[content.sport];
  const sport = sportText(content);
  const division = content.hyroxDivision ? hyroxDivisionLabels[content.hyroxDivision] : null;

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex items-start gap-2">
        <div className="flex min-h-8 min-w-0 flex-1 items-center gap-1 max-lg:min-h-11">
          {readOnly ? (
            <h2 className={titleClass}>{title}</h2>
          ) : (
            <>
              <InlineTitle title={title} onRename={onRename} className={titleClass} />
              <button
                type="button"
                onClick={() => onEdit("title")}
                aria-label="Modifier le nom de la séance"
                className="-my-2.5 grid size-11 shrink-0 place-items-center rounded-[9px] text-muted transition-[background-color,color,scale] duration-150 hover:bg-surface-2 hover:text-text active:scale-[0.95] lg:my-0 lg:size-8"
              >
                <PenLine aria-hidden size={15} strokeWidth={1.9} />
              </button>
            </>
          )}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <HeadField
          label={`Discipline : ${sport}`}
          readOnly={readOnly}
          onEdit={() => onEdit("sport")}
          className={sportTone(content.sport)}
        >
          <Icon aria-hidden size={14} strokeWidth={2} className="shrink-0" />
          <span className="truncate">{sport}</span>
        </HeadField>
        {content.sport === "hyrox" ? (
          <HeadField
            label={`Charges : ${division ?? "du sportif"}`}
            readOnly={readOnly}
            onEdit={() => onEdit("division")}
            className="bg-field text-text inset-ring inset-ring-field-ring"
          >
            <span className="text-[11.5px] font-semibold text-faint">Charges</span>
            <span className={`truncate ${division ? "" : "font-medium text-muted"}`}>
              {division ?? "du sportif"}
            </span>
          </HeadField>
        ) : null}
        <p
          data-session-totals
          className="ml-1.5 text-[13px] leading-[1.35] font-medium text-muted tabular-nums"
        >
          {sessionTotalsText(content, durationMinutes)}
        </p>
      </div>
      {status}
    </div>
  );
}

function HeadField({
  label,
  readOnly,
  onEdit,
  className,
  children,
}: {
  label: string;
  readOnly: boolean;
  onEdit: () => void;
  className: string;
  children: ReactNode;
}) {
  if (readOnly) return <span className={`${fieldClass} ${className}`}>{children}</span>;
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={label}
      className={`${fieldClass} ${pressableClass} ${className}`}
    >
      {children}
      <ChevronDown aria-hidden size={14} strokeWidth={2} className="shrink-0 opacity-80" />
    </button>
  );
}
