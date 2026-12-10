"use client";

import { ChevronDown, ChevronRight, Ellipsis, Plus, UserRound } from "lucide-react";
import type { ReactNode } from "react";

import { asBlocksContent } from "@/domain/training/blocks/from-v2";
import type { Week } from "@/domain/training/program-plan";
import { orderedSessions, sessionDay, sessionMoment } from "@/domain/training/scheduling";
import {
  MAX_SESSIONS_PER_DAY,
  sessionMomentLabels,
  type SessionDraft,
  type Weekday,
} from "@/domain/training/session-v2";
import { sessionHeadline } from "@/domain/training/session-view";

import { sportText } from "./session-head";
import { SessionTile } from "./session-tile";

// Une semaine de l'agenda (maquette v18 : weekHeadHtml, weekGridHtml, weekCardHtml, sesRow). En-tête :
// « Semaine 3 » puis son nom et ses dates (jours fixes) ou « 4 séances » (dans l'ordre), jamais de
// total. Corps, selon la vue :
// - « grid » (ordinateur, de gauche à droite) : 7 colonnes de jours, ou les cases à la suite ;
// - « row » (téléphone, de gauche à droite) : une rangée qui glisse, une colonne par jour ou par case ;
// - « list » (téléphone, liste ; ordinateur, semaines à gauche) : une ligne par séance.

export type AgendaDay = { day: Weekday; short: string; long: string; date: string | null };

export type WeekCardProps = {
  week: Week;
  name: string | null;
  // « 30 nov. – 6 déc. » (jours fixes d'un programme daté).
  range: string | null;
  days: AgendaDay[];
  current: boolean;
  layout: "grid" | "row" | "list";
  open: boolean;
  onToggle: () => void;
  selected: string | null;
  readOnly: boolean;
  // Le « ⋯ » de la semaine (un MoreMenu), et ce qui se dit sous l'en-tête (semaine passée).
  menu?: ReactNode;
  note?: ReactNode;
  // La séance ouverte sous la semaine (ordinateur, de gauche à droite).
  panel?: ReactNode;
  coachLabel: (session: SessionDraft) => string | undefined;
  onOpen: (key: string) => void;
  onDelete?: (key: string) => void;
  onSessionMenu?: (key: string) => void;
  // « + Séance » : le jour en jours fixes, null dans l'ordre (ou « le premier jour libre »).
  onAdd?: (day: Weekday | null) => void;
};

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? "s" : ""}`;
const dayHead = "pl-0.5 text-[11.5px] font-semibold tracking-[0.02em] text-faint uppercase";
const dashed =
  "flex items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] border-dashed border-line-2 text-[12.5px] font-semibold text-faint transition-[scale,color,background-color] duration-150 hover:border-violet hover:bg-violet-soft hover:text-violet-text active:scale-[0.98]";

// Ce que dit l'étiquette d'une case : « MATIN · RUNNING » (jours fixes, plusieurs séances ce jour-là),
// « Séance 2 · Musculation » (dans l'ordre) ; une séance vide est « À écrire ».
function tileLabel(session: SessionDraft, week: Week, position: number): string {
  const content = asBlocksContent(session.content);
  const sport = content.items.length === 0 ? "À écrire" : sportText(content);
  if (week.scheduling !== "fixed") return `Séance ${position} · ${sport}`;
  const moment = momentText(session, week);
  return [moment, sport].filter(Boolean).join(" · ");
}

function momentText(session: SessionDraft, week: Week): string | null {
  const day = sessionDay(session);
  if (!day || week.sessions.filter((other) => sessionDay(other) === day).length < 2) return null;
  const moment = sessionMoment(session);
  return moment ? sessionMomentLabels[moment] : null;
}

export function WeekHead({
  week,
  name,
  range,
  current,
  open,
  onToggle,
  menu,
}: Pick<WeekCardProps, "week" | "name" | "range" | "current" | "open" | "onToggle" | "menu">) {
  const sub = [
    name,
    week.scheduling === "fixed" && range ? range : plural(week.sessions.length, "séance"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-[8px] px-0.5 text-left lg:min-h-10"
      >
        <ChevronDown
          aria-hidden
          size={16}
          strokeWidth={2}
          className={`shrink-0 text-faint transition-transform duration-150 ease-out ${open ? "" : "-rotate-90"}`}
        />
        <strong className="text-[14.5px] font-semibold whitespace-nowrap text-text">
          Semaine {week.index}
        </strong>
        <span className="min-w-0 truncate text-[12.5px] text-muted">{sub}</span>
      </button>
      {current ? (
        <span className="inline-flex h-5 shrink-0 items-center rounded-[5px] bg-violet-soft px-1.5 text-[10.5px] font-semibold text-violet-text">
          en cours
        </span>
      ) : null}
      {week.light ? (
        <span className="inline-flex h-5 shrink-0 items-center rounded-[5px] bg-bg px-1.5 text-[10.5px] font-semibold text-muted">
          allégée
        </span>
      ) : null}
      {menu}
    </div>
  );
}

// Une ligne de séance (vue liste) : le jour (« LUN 1 ») ou le numéro (« N° 2 »), la barre de la
// discipline, le titre, puis « Matin · ≈ 50 min · 10,6 km ». Relecture de la tranche 4 : la ligne a
// le même « ⋯ » que la case (44 px de large, toute la hauteur), à la place du chevron.
// Une séance avec le coach (10/12) : en tête de la deuxième ligne, le même noir plein que le bandeau
// de la case (le titre garde toute la largeur).
export function SessionRow({
  session,
  week,
  position,
  days,
  current,
  coach,
  onOpen,
  onMenu,
}: {
  session: SessionDraft;
  week: Week;
  position: number;
  days: AgendaDay[];
  current: boolean;
  // « Sam 7 · 10:00 » (SessionTile).
  coach?: string;
  onOpen: () => void;
  onMenu?: () => void;
}) {
  const content = asBlocksContent(session.content);
  const day = week.scheduling === "fixed" ? sessionDay(session) : null;
  const dayInfo = day ? days.find((item) => item.day === day) : undefined;
  const empty = content.items.length === 0;
  const name = empty ? "Séance vide" : session.title;
  const sub = [momentText(session, week), empty ? "Touche pour écrire" : sessionHeadline(session)]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      data-session-key={session.key}
      className={`relative flex min-h-14 w-full min-w-0 items-stretch overflow-hidden rounded-[13px] transition-[background-color] duration-150 ${
        current ? "bg-surface inset-ring-2 inset-ring-violet-ring" : "bg-surface-2 hover:bg-surface"
      }`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${barOf(content.sport)}`} />
      <button
        type="button"
        onClick={onOpen}
        aria-current={current ? "true" : undefined}
        className={`flex min-w-0 flex-1 items-center gap-3 rounded-[13px] py-2 pl-3.5 text-left transition-[scale] duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet active:scale-[0.99] ${
          onMenu ? "pr-1" : "pr-2.5"
        }`}
      >
        <span className="flex w-9 shrink-0 flex-col items-center leading-none">
          <span className="text-[10.5px] font-semibold tracking-[0.04em] text-faint uppercase">
            {dayInfo ? dayInfo.short : "N°"}
          </span>
          <b className="mt-0.5 text-[15px] font-semibold text-text tabular-nums">
            {dayInfo ? (dayInfo.date ?? "") : position}
          </b>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14px] leading-[1.25] font-semibold text-text">
            {name}
          </span>
          {coach ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="flex h-5 shrink-0 items-center gap-1 rounded-[5px] bg-cta px-1.5 text-[11.5px] leading-none font-semibold whitespace-nowrap text-on-cta tabular-nums">
                <UserRound aria-hidden size={12} strokeWidth={2.2} className="shrink-0" />
                <span className="sr-only">Avec le coach, </span>
                {coach}
              </span>
              <span className="truncate text-[12.5px] leading-[1.3] text-muted">{sub}</span>
            </span>
          ) : (
            <span className="truncate text-[12.5px] leading-[1.3] text-muted">{sub}</span>
          )}
        </span>
        {onMenu ? null : (
          <ChevronRight aria-hidden size={16} strokeWidth={2} className="shrink-0 text-faint" />
        )}
      </button>
      {onMenu ? (
        <button
          type="button"
          onClick={onMenu}
          aria-label={`Actions de la séance « ${name} »`}
          className="grid w-11 shrink-0 place-items-center rounded-[13px] text-muted transition-[color,scale] duration-150 hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet active:scale-[0.94]"
        >
          <Ellipsis aria-hidden size={16} strokeWidth={2} />
        </button>
      ) : null}
    </div>
  );
}

function barOf(sport: string): string {
  if (sport === "running" || sport === "walking") return "bg-run-fill";
  if (sport === "strength") return "bg-strength-fill";
  if (sport === "hyrox") return "bg-hyrox-fill";
  return "bg-faint";
}

export function WeekCard(props: WeekCardProps) {
  const { week, layout, open, readOnly, selected, days, onOpen, onAdd } = props;
  const sessions = orderedSessions(week);
  const fixed = week.scheduling === "fixed";
  const phone = layout === "row";
  const max = layout === "grid" ? 12 : 8;
  const tile = (session: SessionDraft, position: number) => (
    <SessionTile
      key={session.key}
      session={session}
      label={tileLabel(session, week, position)}
      current={session.key === selected}
      max={max}
      coach={props.coachLabel(session)}
      onOpen={() => onOpen(session.key)}
      onMenu={props.onSessionMenu ? () => props.onSessionMenu?.(session.key) : undefined}
      onDelete={props.onDelete ? () => props.onDelete?.(session.key) : undefined}
    />
  );
  // Rangée du téléphone : des colonnes de 148 px qui glissent, calées sur le bord.
  const rowClass =
    "-mx-4 grid snap-x snap-mandatory auto-cols-[148px] grid-flow-col items-start gap-2 overflow-x-auto scroll-px-4 px-4 pt-2 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:snap-start";

  let body: ReactNode = null;
  if (open && layout === "list") {
    body = (
      <div className="flex flex-col gap-1.5">
        {sessions.map((session, i) => (
          <SessionRow
            key={session.key}
            session={session}
            week={week}
            position={i + 1}
            days={days}
            current={session.key === selected}
            coach={props.coachLabel(session)}
            onOpen={() => onOpen(session.key)}
            onMenu={props.onSessionMenu ? () => props.onSessionMenu?.(session.key) : undefined}
          />
        ))}
        {readOnly || !onAdd ? null : (
          <button
            type="button"
            onClick={() => onAdd(null)}
            aria-label={`Ajouter une séance à la semaine ${week.index}`}
            className={`${dashed} min-h-11`}
          >
            <Plus aria-hidden size={15} strokeWidth={2} />
            Séance
          </button>
        )}
      </div>
    );
  } else if (open && fixed) {
    // Relecture de la tranche 4 : une séance sans jour (« Changer de jour » → « Sans jour ») reste
    // visible, dans un groupe « Sans jour » après les jours (une colonne de plus au téléphone).
    const dayless = sessions.filter((session) => sessionDay(session) === null);
    const daylessHead = <div className={dayHead}>Sans jour</div>;
    const daylessTiles = dayless.map((session) => tile(session, sessions.indexOf(session) + 1));
    const columns = days.map((item) => {
      const list = sessions.filter((session) => sessionDay(session) === item.day);
      return (
        <div key={item.day} className="flex min-w-0 flex-col gap-1.5">
          <div className={`flex items-baseline gap-[5px] ${dayHead}`}>
            {item.short}
            {item.date ? (
              <b className="text-[13px] font-semibold text-text-2">{item.date}</b>
            ) : null}
          </div>
          {list.map((session) => tile(session, sessions.indexOf(session) + 1))}
          {readOnly || !onAdd ? null : list.length === 0 ? (
            <button
              type="button"
              onClick={() => onAdd(item.day)}
              aria-label={`Ajouter une séance le ${item.long}`}
              className={`${dashed} min-h-24 lg:min-h-[96px]`}
            >
              <Plus aria-hidden size={16} strokeWidth={2} />
            </button>
          ) : list.length < MAX_SESSIONS_PER_DAY ? (
            <button
              type="button"
              onClick={() => onAdd(item.day)}
              aria-label={`Ajouter une autre séance le ${item.long}`}
              className={`${dashed} tap-44 h-8 rounded-[10px] text-[12px]`}
            >
              <Plus aria-hidden size={14} strokeWidth={2} />
              Séance
            </button>
          ) : null}
        </div>
      );
    });
    body = phone ? (
      <div className={rowClass}>
        {columns}
        {dayless.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            {daylessHead}
            {daylessTiles}
          </div>
        ) : null}
      </div>
    ) : (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-7 gap-2">{columns}</div>
        {dayless.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {daylessHead}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] items-start gap-2">
              {daylessTiles}
            </div>
          </div>
        ) : null}
      </div>
    );
  } else if (open) {
    body = (
      <div
        className={
          phone
            ? rowClass
            : "grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] items-start gap-2"
        }
      >
        {sessions.map((session, i) => tile(session, i + 1))}
        {readOnly || !onAdd ? null : (
          <button
            type="button"
            onClick={() => onAdd(null)}
            aria-label={`Ajouter une séance à la semaine ${week.index}`}
            className={`${dashed} min-h-24`}
          >
            <Plus aria-hidden size={16} strokeWidth={2} />
            Séance
          </button>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label={`Semaine ${week.index}`}
      data-week={week.index}
      className={
        layout === "grid"
          ? "flex-none rounded-[16px] bg-surface inset-ring inset-ring-line [overflow:clip]"
          : "flex flex-col gap-2"
      }
    >
      <div className={layout === "grid" ? "py-2 pr-2.5 pl-3" : ""}>
        <WeekHead {...props} />
      </div>
      {open && props.note ? (
        <div className={layout === "grid" ? "px-3.5 pb-2" : ""}>{props.note}</div>
      ) : null}
      {body ? <div className={layout === "grid" ? "px-3.5 pb-3.5" : ""}>{body}</div> : null}
      {open && props.panel ? props.panel : null}
    </section>
  );
}
