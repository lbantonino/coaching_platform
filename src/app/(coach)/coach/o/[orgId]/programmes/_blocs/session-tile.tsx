"use client";

import { Ellipsis, Route, Timer, UserRound, X } from "lucide-react";
import { useId } from "react";

import { asBlocksContent } from "@/domain/training/blocks/from-v2";
import type { SessionContentV3 } from "@/domain/training/blocks/schema";
import { tileModel, tileStats, type TileRow, type TileTone } from "@/domain/training/blocks/tile";
import type { SessionDraft } from "@/domain/training/session-v2";

// La case d'une séance dans l'agenda des semaines (maquette v18 : tileIn, tileBody, tileRows ; graisses
// de la v13 : titre 600, noms 500, valeurs 400). En haut la durée façon Garmin et les km (petits, gris),
// la discipline en petites capitales à sa couleur, le titre, puis TOUTE la séance : chaque étape avec
// sa petite barre de couleur, un groupe dans son cadre gris « Répéter ×6 » au badge de la discipline.
// Toute la case ouvre la séance ; « ⋯ » ouvre son menu sans l'ouvrir ; « × » la supprime (Annuler).
// Sur ordinateur, « ⋯ » et « × » se posent sur le coin et n'apparaissent qu'au survol ou au clavier ;
// au doigt, ils restent visibles, « ⋯ » sous « × », chacun avec une cible de 44 × 44 px qui ne
// chevauche pas l'autre (relecture de la tranche 4).
// Une séance avec le coach (10/12, choix a d'Antonino) : un bandeau plein en tête de la case, noir en
// clair et blanc en sombre (--cta), « Sam 28 · 10:00 » ; il se voit de loin. Au doigt, « × » et « ⋯ »
// descendent de la hauteur du bandeau pour rester à leur place à côté du contenu.

const toneBar: Record<TileTone, string> = {
  run: "bg-run-fill",
  strength: "bg-strength-fill",
  hyrox: "bg-hyrox-fill",
  other: "bg-faint",
  rest: "bg-line-2",
};

// La couleur du domaine : l'étiquette de la discipline et le badge des groupes.
function domain(content: SessionContentV3): { text: string; badge: string } {
  switch (content.sport) {
    case "running":
    case "walking":
      return { text: "text-run-text", badge: "bg-run-fill text-on-run-fill" };
    case "strength":
      return { text: "text-strength-text", badge: "bg-strength-fill text-on-strength-fill" };
    case "hyrox":
      return { text: "text-hyrox", badge: "bg-hyrox-fill text-on-hyrox-fill" };
    default:
      return { text: "text-faint", badge: "bg-faint text-surface" };
  }
}

function Rows({ rows, badge }: { rows: TileRow[]; badge: string }) {
  return rows.map((row, i) => {
    if (row.kind === "note") {
      return (
        <span
          key={i}
          className="relative min-w-0 pl-2.5 text-[12.5px] leading-[1.3] break-words text-text-2 italic"
        >
          {row.text}
        </span>
      );
    }
    if (row.kind === "group") {
      return (
        <span
          key={i}
          className="flex min-w-0 flex-col gap-[9px] rounded-[10px] bg-surface-2 px-2 pt-2 pb-2.5"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <b className="text-[10px] leading-none font-semibold tracking-[0.07em] text-text-2 uppercase">
              {row.word}
            </b>
            {row.badge ? (
              <i
                className={`rounded-[4px] px-[5px] py-px text-[10.5px] leading-[1.3] font-semibold not-italic tabular-nums ${badge}`}
              >
                {row.badge}
              </i>
            ) : null}
          </span>
          <Rows rows={row.rows} badge={badge} />
        </span>
      );
    }
    return (
      <span key={i} className="relative flex min-w-0 flex-col gap-px pl-2.5">
        <span
          aria-hidden
          className={`absolute inset-y-0.5 left-0 w-[3px] rounded-[2px] ${toneBar[row.tone]}`}
        />
        <b className="text-[12.5px] leading-[1.3] font-medium break-words text-text">{row.name}</b>
        {row.value ? (
          <small className="text-[11.5px] leading-[1.35] font-normal break-words text-muted">
            {row.value}
          </small>
        ) : null}
        {row.rest ? (
          <small className="text-[11.5px] leading-[1.35] font-normal text-muted">{row.rest}</small>
        ) : null}
      </span>
    );
  });
}

const cornerClass =
  "max-lg:after:absolute max-lg:after:top-1/2 max-lg:after:left-1/2 max-lg:after:size-11 max-lg:after:-translate-x-1/2 max-lg:after:-translate-y-1/2 max-lg:after:content-[''] absolute z-10 grid size-[26px] place-items-center rounded-[8px] bg-surface text-muted inset-ring inset-ring-line-2 transition-[opacity,color,scale] duration-150 active:scale-[0.94] focus-visible:opacity-100 lg:size-[22px] lg:shadow-lift [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/tile:opacity-100";

export function SessionTile({
  session,
  label,
  current = false,
  max,
  coach,
  onOpen,
  onMenu,
  onDelete,
}: {
  session: SessionDraft;
  // « MATIN · RUNNING » (jours fixes), « Séance 2 · Musculation » (dans l'ordre).
  label: string;
  current?: boolean;
  // Lignes au plus : 12 sur ordinateur, 8 au doigt (maquette).
  max: number;
  // « Sam 7 · 10:00 » : séance avec le coach, son jour est verrouillé (BR-06).
  coach?: string;
  onOpen: () => void;
  onMenu?: () => void;
  onDelete?: () => void;
}) {
  const content = asBlocksContent(session.content);
  const empty = content.items.length === 0;
  const name = empty ? "Séance vide" : session.title;
  const { rows, more } = tileModel(content, max);
  const stats = tileStats(content, session.durationMinutes);
  const tone = domain(content);
  // Le nom du bouton est le titre (« Force A ») ; le reste de la case le décrit.
  const id = useId();
  return (
    <div className="group/tile relative flex min-w-0 flex-col" data-session-key={session.key}>
      <button
        type="button"
        onClick={onOpen}
        aria-current={current ? "true" : undefined}
        aria-labelledby={`${id}-t`}
        aria-describedby={`${id}-k ${id}-s ${id}-r ${id}-c`}
        className={`flex min-w-0 flex-1 flex-col gap-[5px] rounded-[16px] bg-surface pt-3 pr-3 pb-3.5 pl-3 text-left transition-[scale,box-shadow] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet lg:rounded-[13px] ${
          current
            ? "inset-ring-2 inset-ring-violet-ring shadow-lift"
            : "inset-ring inset-ring-line-2"
        }`}
      >
        {coach ? (
          // Le bandeau couvre le haut de la case, à 1 px du bord : le trait de la case l'entoure.
          <span
            id={`${id}-c`}
            className="-mx-[11px] -mt-[11px] mb-[7px] flex h-7 min-w-0 items-center gap-1.5 rounded-t-[15px] bg-cta px-[11px] text-[12px] leading-none font-semibold text-on-cta tabular-nums lg:rounded-t-[12px]"
          >
            <UserRound aria-hidden size={13} strokeWidth={2.2} className="shrink-0" />
            <span className="sr-only">Avec le coach, </span>
            <span className="min-w-0 truncate">{coach}</span>
          </span>
        ) : null}
        {stats.clock || stats.km ? (
          <span
            id={`${id}-s`}
            className="flex flex-wrap gap-x-2.5 gap-y-0.5 pr-[22px] text-[11px] leading-[1.3] font-medium text-muted tabular-nums lg:pr-0"
          >
            {stats.clock ? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Timer aria-hidden size={12} strokeWidth={2} className="text-faint" />
                <span className="sr-only">Durée estimée </span>
                {stats.clock}
              </span>
            ) : null}
            {stats.km ? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Route aria-hidden size={12} strokeWidth={2} className="text-faint" />
                <span className="sr-only">Distance estimée </span>
                {stats.km}
              </span>
            ) : null}
          </span>
        ) : null}
        <span
          id={`${id}-k`}
          className={`mt-[3px] text-[10px] leading-[1.3] font-semibold tracking-[0.07em] uppercase ${
            onMenu ? "max-lg:pr-6" : stats.clock || stats.km ? "" : "pr-[22px] lg:pr-0"
          } ${empty ? "text-faint" : tone.text}`}
        >
          {label}
        </span>
        <span
          id={`${id}-t`}
          className={`line-clamp-3 text-[14px] leading-[1.25] font-semibold break-words text-text ${
            onMenu ? "max-lg:pr-6" : ""
          }`}
        >
          {name}
        </span>
        {empty ? (
          <span id={`${id}-r`} className="mt-auto pt-1 text-[12px] leading-[1.35] text-muted">
            Touche pour écrire
          </span>
        ) : (
          <span
            id={`${id}-r`}
            className={`mt-[7px] flex min-w-0 flex-col gap-[9px] ${
              onMenu && !(stats.clock || stats.km) ? "max-lg:pr-6" : ""
            }`}
          >
            <Rows rows={rows} badge={tone.badge} />
            {more > 0 ? (
              <span className="pl-2.5 text-[11.5px] leading-[1.3] font-medium text-muted">
                + {more} autre{more > 1 ? "s" : ""}
              </span>
            ) : null}
          </span>
        )}
      </button>
      {onMenu ? (
        <button
          type="button"
          onClick={onMenu}
          aria-label={`Actions de la séance « ${name} »`}
          className={`${cornerClass} ${coach ? "top-[79px]" : "top-[50px]"} right-1.5 hover:text-text lg:-top-[7px] lg:right-[19px]`}
        >
          <Ellipsis aria-hidden size={14} strokeWidth={2} />
        </button>
      ) : null}
      {onDelete ? (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Supprimer la séance « ${name} »`}
          className={`${cornerClass} ${coach ? "top-[35px]" : "top-1.5"} right-1.5 hover:text-danger hover:inset-ring-danger lg:-top-[7px] lg:-right-[7px]`}
        >
          <X aria-hidden size={13} strokeWidth={2.2} />
        </button>
      ) : null}
    </div>
  );
}
