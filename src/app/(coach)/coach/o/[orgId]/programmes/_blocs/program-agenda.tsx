"use client";

import { Columns3, List, PanelLeft, Plus } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { SegmentedControl } from "@/components/ui/segmented-control";
import { MAX_WEEKS } from "@/domain/training/plan-edit";
import { weekName, type ProgramPlan, type Week } from "@/domain/training/program-plan";
import { plannedDate, weekMonday, weekdayLabels } from "@/domain/training/scheduling";
import { WEEKDAYS, type SessionDraft, type Weekday } from "@/domain/training/session-v2";

import { WeekCard, type AgendaDay } from "./week-card";

// L'agenda des semaines d'un programme ou d'un modèle (maquette v18 : deskHtml, splitWeeksHtml,
// phoneProgram). Ordinateur, deux vues : les semaines l'une sous l'autre, leurs séances de gauche à
// droite et la séance ouverte juste dessous ; ou les semaines à gauche et la séance au milieu.
// Téléphone, deux vues : une liste, ou une rangée qui glisse. Le choix est gardé dans ce navigateur.

type Plan = Pick<ProgramPlan, "weeks" | "phases">;

export type AgendaView = "rows" | "split";
export type PhoneView = "list" | "row";

const DESK_KEY = "coory:agenda-vue";
const PHONE_KEY = "coory:agenda-vue-tel";

// Le choix de vue, lu dans ce navigateur sans saut au rendu (même valeur au serveur et à l'hydratation,
// puis celle gardée).
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};
function useStoredChoice<T extends string>(
  key: string,
  values: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const read = () => {
    try {
      const stored = window.localStorage.getItem(key);
      return values.find((value) => value === stored) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const value = useSyncExternalStore(subscribe, read, () => fallback);
  const set = (next: T) => {
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // Navigation privée : le choix vaut pour la visite.
    }
    listeners.forEach((listener) => listener());
  };
  return [value, set];
}

const dayMonth = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayOnly = new Intl.DateTimeFormat("fr-BE", { day: "numeric", timeZone: "UTC" });
const weekdayLong = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "UTC" });
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

// « 30 nov. – 6 déc. », « 1 – 7 déc. ».
export function weekRange(startDate: string, index: number): string {
  const monday = asDate(weekMonday(startDate, index));
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return monday.getUTCMonth() === sunday.getUTCMonth()
    ? `${dayOnly.format(monday)} – ${dayMonth.format(sunday)}`
    : `${dayMonth.format(monday)} – ${dayMonth.format(sunday)}`;
}

// Les 7 jours d'une semaine : « LUN 1 » (programme daté) ou « LUN » (modèle).
function weekDays(startDate: string | null, index: number): AgendaDay[] {
  return WEEKDAYS.map((day) => {
    const iso = startDate ? plannedDate(startDate, index, day) : null;
    return {
      day,
      short: weekdayLabels[day],
      long: iso ? weekdayLong.format(asDate(iso)) : weekdayLabels[day].toLowerCase(),
      date: iso ? dayOnly.format(asDate(iso)) : null,
    };
  });
}

// Amener une semaine à l'écran (celle de l'appareil affiché : l'agenda est rendu deux fois).
export function revealWeek(index: number) {
  const target = [...document.querySelectorAll<HTMLElement>(`[data-week="${index}"]`)].find(
    (node) => node.offsetParent !== null,
  );
  target?.scrollIntoView({ block: "start" });
}

// Ordinateur : la séance ouverte sous sa semaine vient à l'écran, sans saut si elle y est déjà (maquette
// reveal) : son haut en premier, quitte à ne pas montrer son bas.
function reveal(element: HTMLElement | null, pad = 12) {
  const scroller = element?.closest<HTMLElement>("[data-agenda-scroll]");
  if (!element || !scroller) return;
  const box = element.getBoundingClientRect();
  const frame = scroller.getBoundingClientRect();
  if (box.top < frame.top + pad) scroller.scrollTop -= frame.top + pad - box.top;
  else if (box.bottom > frame.bottom - pad)
    scroller.scrollTop += Math.min(box.bottom - (frame.bottom - pad), box.top - (frame.top + pad));
}

// L'écran de l'ordinateur (≥ 1024 px) : la séance s'y ouvre dans l'agenda ; sur téléphone, sa page.
const desktopQuery = "(min-width: 1024px)";
const subscribeDesktop = (listener: () => void) => {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
export const useDesktop = () =>
  useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  );

export type ProgramAgendaProps = {
  plan: Plan;
  readOnly: boolean;
  startDate: string | null;
  // Semaine en cours d'un programme daté (« en cours »).
  currentWeek: number | null;
  selected: string | null;
  coachLabel: (session: SessionDraft) => string | undefined;
  weekNote?: (week: Week) => ReactNode;
  weekMenu?: (week: Week) => ReactNode;
  onOpen: (key: string, weekIndex: number) => void;
  onDelete?: (key: string, weekIndex: number) => void;
  onSessionMenu?: (key: string, weekIndex: number) => void;
  onAdd?: (weekIndex: number, day: Weekday | null) => void;
  onAddWeek?: () => void;
  // La séance ouverte sur ordinateur : sous sa semaine (avec « Fermer la séance »), ou au milieu
  // (semaines à gauche). Sous sa semaine, la toucher de nouveau la referme (onClose).
  editor?: { key: string; weekIndex: number; node: (closable: boolean) => ReactNode } | null;
  onClose?: () => void;
  // Retour d'une séance (?semaine=) : cette semaine est amenée à l'écran.
  focusWeek?: number | null;
};

export function ProgramAgenda(props: ProgramAgendaProps) {
  const { plan, readOnly, startDate, editor } = props;
  const [view, setView] = useStoredChoice<AgendaView>(DESK_KEY, ["rows", "split"], "rows");
  const [phoneView, setPhoneView] = useStoredChoice<PhoneView>(PHONE_KEY, ["list", "row"], "list");
  // Semaines repliées (toutes ouvertes au départ : une longue page qui défile).
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());
  const toggle = (index: number) =>
    setClosed((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  // Retour d'une séance : la semaine revient à l'écran (sur l'appareil affiché).
  const { focusWeek } = props;
  useEffect(() => {
    if (focusWeek) revealWeek(focusWeek);
  }, [focusWeek]);

  // Une autre séance ouverte : sous sa semaine, elle vient à l'écran ; au milieu, elle part du haut.
  const panelRef = useRef<HTMLDivElement>(null);
  const middleRef = useRef<HTMLElement>(null);
  const openKey = editor?.key ?? null;
  useEffect(() => {
    if (!openKey) return;
    if (view === "rows") reveal(panelRef.current);
    else middleRef.current?.scrollTo({ top: 0 });
  }, [openKey, view]);

  const card = (
    week: Week,
    layout: "grid" | "row" | "list",
    panel?: ReactNode,
    toggles = false,
  ) => (
    <WeekCard
      key={week.index}
      week={week}
      name={weekName(plan, week.index)}
      range={startDate ? weekRange(startDate, week.index) : null}
      days={weekDays(startDate, week.index)}
      current={props.currentWeek === week.index}
      layout={layout}
      open={!closed.has(week.index)}
      onToggle={() => toggle(week.index)}
      selected={props.selected}
      readOnly={readOnly}
      menu={props.weekMenu?.(week)}
      note={props.weekNote?.(week)}
      panel={panel}
      coachLabel={props.coachLabel}
      onOpen={(key) =>
        toggles && openKey === key && props.onClose
          ? props.onClose()
          : props.onOpen(key, week.index)
      }
      onDelete={props.onDelete ? (key) => props.onDelete?.(key, week.index) : undefined}
      onSessionMenu={
        props.onSessionMenu ? (key) => props.onSessionMenu?.(key, week.index) : undefined
      }
      onAdd={props.onAdd ? (day) => props.onAdd?.(week.index, day) : undefined}
    />
  );

  const addWeek = (phone: boolean) =>
    readOnly || !props.onAddWeek ? null : (
      <button
        type="button"
        onClick={props.onAddWeek}
        disabled={plan.weeks.length >= MAX_WEEKS}
        className={`inline-flex items-center justify-center gap-1.5 rounded-[12px] font-semibold text-violet-text transition-[scale,background-color] duration-150 hover:bg-violet-soft active:scale-[0.98] disabled:text-faint ${
          phone
            ? "min-h-12 bg-surface text-[14px] inset-ring inset-ring-field-ring"
            : "h-10 self-start px-3 text-[13px]"
        }`}
      >
        <Plus aria-hidden size={15} strokeWidth={2.2} />
        Semaine
      </button>
    );

  const count = `${plan.weeks.length} semaine${plan.weeks.length > 1 ? "s" : ""}`;
  const deskBar = (
    <div className="flex items-center justify-between gap-3 px-1">
      <span className="text-[13px] text-muted">{count}</span>
      <SegmentedControl
        label="Vue de l'agenda"
        size="page"
        value={view}
        onChange={setView}
        options={[
          {
            value: "rows",
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Columns3 aria-hidden size={14} strokeWidth={2} />
                De gauche à droite
              </span>
            ),
          },
          {
            value: "split",
            label: (
              <span className="inline-flex items-center gap-1.5">
                <PanelLeft aria-hidden size={14} strokeWidth={2} />
                Semaines à gauche
              </span>
            ),
          },
        ]}
      />
    </div>
  );

  return (
    <>
      {/* ---------------- Ordinateur ---------------- */}
      <div className="hidden min-h-0 flex-1 flex-col gap-3 lg:flex">
        {deskBar}
        {view === "rows" ? (
          <div
            data-agenda-scroll=""
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pb-4"
          >
            {plan.weeks.map((week) =>
              card(
                week,
                "grid",
                editor && editor.weekIndex === week.index ? (
                  <div
                    ref={panelRef}
                    className="border-t border-line bg-surface px-[18px] pt-4 pb-5"
                  >
                    {editor.node(true)}
                  </div>
                ) : undefined,
                true,
              ),
            )}
            {addWeek(false)}
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(300px,340px)_minmax(0,1fr)] gap-3">
            <section
              aria-label="Semaines"
              className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain rounded-[20px] bg-surface p-3.5"
            >
              {plan.weeks.map((week) => card(week, "list"))}
              {addWeek(false)}
            </section>
            <section
              ref={middleRef}
              aria-label="Séance"
              className="min-h-0 overflow-y-auto overscroll-contain rounded-[20px] bg-surface p-[18px]"
            >
              {editor ? (
                editor.node(false)
              ) : (
                <p className="py-10 text-center text-[14px] text-muted">
                  Choisis une séance à gauche, ou ajoute-en une avec « + Séance ».
                </p>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ---------------- Téléphone ---------------- */}
      <div className="flex flex-col gap-4 lg:hidden">
        <SegmentedControl
          label="Vue de l'agenda"
          size="full"
          value={phoneView}
          onChange={setPhoneView}
          options={[
            {
              value: "list",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <List aria-hidden size={15} strokeWidth={2} />
                  Liste
                </span>
              ),
            },
            {
              value: "row",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Columns3 aria-hidden size={15} strokeWidth={2} />
                  De gauche à droite
                </span>
              ),
            },
          ]}
        />
        {plan.weeks.map((week) => card(week, phoneView === "row" ? "row" : "list"))}
        {addWeek(true)}
      </div>
    </>
  );
}
