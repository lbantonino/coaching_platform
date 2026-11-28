"use client";

import { CalendarDays, ChevronRight, Hand, MapPin, Pencil, Repeat, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";

import { useMoney } from "@/components/blocks/money-context";
import { SESSION_WINDOW_TITLE, useSessionWindow } from "@/components/blocks/session-modal";
import { Avatar } from "@/components/ui/avatar";
import { ActionMenu } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { currencySymbol } from "@/domain/billing/money";
import { alertLabel, alertOptions, parseAlerts } from "@/domain/sessions/alerts";
import {
  RECURRENCE_PRESETS,
  normalizeRule,
  presetLabels,
  presetOf,
  presetRule,
  type RecurrencePreset,
  type RecurrenceRule,
} from "@/domain/sessions/recurrence";
import { disciplineLabels, type Discipline } from "@/domain/training/discipline";
import { dayLabel } from "@/features/agenda/calendar";
import type { MoveSessionInput, SessionFormState } from "@/features/sessions/actions";
import { defaultVatIncluded, type SessionFormInput } from "@/features/sessions/schemas";

import {
  DateChip,
  PopupSelect,
  bigChipClass,
  chipClass,
  chipOnBgClass,
  initialRule,
  timeChipClass,
  toMinutes,
  toTime,
  type PopupItem,
} from "./session-apple-parts";
import { SESSION_DISCIPLINES } from "./session-form-parts";

// Fenêtre d'une séance de l'agenda, proposition B choisie par Antonino le 28/11/2026 : les cartes de
// Coory, chaque valeur en puce grise façon iOS qu'on touche pour la changer ; le nom se change en le
// touchant, un petit crayon le dit (retour du 28/11 : pas de soulignement). En haut, la discipline et
// le type (individuelle ou collective) se changent aussi. La date et les heures, plus grandes et en
// violet, sont les seules à les montrer (plus de date répétée en tête de carte). « Enregistrer »
// n'apparaît qu'après un changement : les champs de la série passent par updateSession, la date et
// l'heure d'UNE date d'une série par moveSession (« seulement cette date » ou « toute la série »,
// comme le glisser) ; une séance unique (ou une série remise à « Jamais ») garde sa date et son heure
// avec le reste. Le reste (TVA, récurrence personnalisée, 2e alerte, jour entier, inscrits) : le
// formulaire complet, dans la même fenêtre, qui reprend les changements en cours. Quand la séance
// change sur le serveur, la fiche reprend ses valeurs sur place, sans se reconstruire.

type Result = { ok: boolean; error?: string };
type Choice = RecurrencePreset | "never" | "custom";
type Kind = "individual" | "group";
// Les fiches proposées (celles de la séance comprises, même archivées) et leur adresse ; ce qu'on dit
// en changeant le type ou le sportif : des paiements sont notés (ils restent au nom de qui a payé),
// des programmes publiés relient la séance.
export type WindowPeople = {
  choices: { id: string; name: string; photoPath: string | null }[];
  hrefPrefix: string;
  paymentsNoted: boolean;
  programNote: string | null;
};
type Fields = {
  title: string;
  kind: Kind;
  location: string;
  date: string;
  start: string;
  end: string;
  choice: Choice;
  endsOn: string;
  discipline: string;
  alert: string;
  price: string;
  method: string;
  notes: string;
  athleteId: string;
  athleteIds: string[];
};

const HELP_KEY = "coory:aide-fenetre-seance";
const KIND_LABELS: Record<Kind, string> = { individual: "Individuelle", group: "Collective" };
const dotColor: Record<Discipline, string> = {
  running: "bg-run-fill",
  strength: "bg-strength-fill",
  hyrox: "bg-hyrox-fill",
  hybrid: "bg-hybrid-fill",
};
const card =
  "flex flex-col gap-1 rounded-[18px] bg-surface px-4 pt-3 pb-2 inset-ring inset-ring-line-soft";
const cardTitle = "text-[13px] font-semibold text-muted";
const row =
  "flex min-h-12 items-center justify-between gap-3 border-b border-line py-1.5 last:border-b-0";
const rowLabel = "shrink-0 text-[14px] text-text-2";
// Le nom de la séance (champ et copie qui lui donne sa largeur : mêmes mesures).
const titleText = "px-1.5 py-0.5 text-[21px] leading-tight font-bold tracking-[-0.02em]";
// Encadré du sportif ou des participants : une seule ligne (03/11).
const box =
  "flex min-h-14 items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 inset-ring inset-ring-line transition-shadow duration-150";
const weekdayLong = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "UTC" });
const noSubscription = () => () => {};
const readHelpSeen = () => {
  try {
    return window.localStorage.getItem(HELP_KEY) === "1";
  } catch {
    return false;
  }
};
const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

// Les champs du formulaire, comme les envoie « Nouvelle séance » (SessionAppleFields) : updateSession
// les relit avec readForm et les mêmes règles.
function formData(v: SessionFormInput): FormData {
  const data = new FormData();
  data.set("stay", "1");
  data.set("window", "1");
  data.set("kind", v.kind);
  data.set("title", v.title);
  data.set("location", v.location);
  data.set("startsOn", v.startsOn);
  data.set("startTime", v.startTime);
  data.set("durationMinutes", v.durationMinutes);
  if (v.allDay) data.set("allDay", "on");
  data.set("alerts", v.alerts ?? "");
  if (v.repeatsWeekly) data.set("repeatsWeekly", "on");
  data.set("recurrence", v.recurrence ?? "");
  data.set("endsOn", v.endsOn);
  if (v.kind === "individual") {
    data.set("athleteId", v.athleteId);
    data.set("newAthleteName", "");
  } else {
    for (const id of v.athleteIds) data.append("athleteIds", id);
  }
  data.set("discipline", v.discipline);
  data.set("price", v.price);
  data.set("paymentMethod", v.paymentMethod);
  if (v.applyVat) data.set("applyVat", "on");
  data.set("vatRate", v.vatRate);
  if (v.vatIncluded) data.set("vatIncluded", "on");
  data.set("notes", v.notes);
  return data;
}

// Les valeurs de la séance telles que la fiche les montre (la date affichée d'une série).
function fieldsOf(
  initial: SessionFormInput,
  occurrence: { date: string; startTime: string } | null,
): Fields {
  const start = (occurrence?.startTime ?? initial.startTime).slice(0, 5);
  const duration = Number(initial.durationMinutes) || 60;
  const alerts = parseAlerts(initial.alerts ?? "", initial.allDay === true) ?? [];
  return {
    title: initial.title,
    kind: initial.kind === "group" ? "group" : "individual",
    location: initial.location,
    date: occurrence?.date ?? initial.startsOn,
    start,
    end: toTime(Math.min(toMinutes(start) + duration, 24 * 60 - 1)),
    choice: presetOf(initialRule(initial), initial.startsOn),
    endsOn: initial.endsOn,
    discipline: initial.discipline,
    alert: alerts[0] === undefined ? "" : String(alerts[0]),
    price: initial.price,
    method: initial.paymentMethod || "transfer",
    notes: initial.notes,
    athleteId: initial.athleteId,
    athleteIds: initial.athleteIds,
  };
}

export function SessionWindowForm({
  sessionId,
  initial,
  occurrence,
  askScope,
  badges,
  people,
  payments,
  extra,
  footerStart,
  writeButton,
  dateHrefPrefix,
  update,
  move,
}: {
  sessionId: string;
  // Les valeurs de la série (sessionFormInitial).
  initial: SessionFormInput;
  // La date affichée (une date de la série), null si la séance n'a plus de date.
  occurrence: { date: string; originalDate: string; startTime: string } | null;
  askScope: boolean;
  // « Aujourd'hui », « Demain », « Déplacée » : null s'il n'y en a pas.
  badges?: ReactNode;
  people: WindowPeople;
  // Le paiement de cette date (et des autres), rendu par le serveur.
  payments: ReactNode;
  // Prochaines dates d'une série.
  extra?: ReactNode;
  footerStart: ReactNode;
  writeButton?: ReactNode;
  // « …/seances/[id]?date= » : la fenêtre suit la date choisie.
  dateHrefPrefix: string;
  update: (previous: SessionFormState, formData: FormData) => Promise<SessionFormState>;
  move: (input: MoveSessionInput) => Promise<Result>;
}) {
  const router = useRouter();
  const toast = useToast();
  const { close, edit } = useSessionWindow();
  const { currency } = useMoney();
  const [pending, startTransition] = useTransition();
  const titleInput = useRef<HTMLInputElement>(null);
  // Date ou heure changée : la fenêtre suit la nouvelle date (adresse), puis l'agenda derrière elle
  // (route interceptée, qui ne se recharge pas avec l'adresse) est redemandé, une fois l'adresse en
  // place : les deux à la fois se marchaient dessus (adresse restée sur l'ancienne date).
  const searchParams = useSearchParams();
  const refreshAt = useRef<string | null>(null);
  useEffect(() => {
    if (refreshAt.current && searchParams.get("date") === refreshAt.current) {
      refreshAt.current = null;
      router.refresh();
    }
  }, [searchParams, router]);

  const allDay = initial.allDay === true;
  const wasSeries = initial.repeatsWeekly === true;
  const initialDuration = Number(initial.durationMinutes) || 60;
  const alerts0 = parseAlerts(initial.alerts ?? "", allDay) ?? [];
  const initialRuleValue = initialRule(initial);
  // Les valeurs enregistrées (b) et celles de la fiche (f).
  const b = fieldsOf(initial, occurrence);
  const [f, setFields] = useState<Fields>(b);
  const set = <K extends keyof Fields>(key: K, value: Fields[K]) =>
    setFields((current) => ({ ...current, [key]: value }));
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Les valeurs envoyées au dernier « Enregistrer » réussi : la fiche ne propose plus de les
  // enregistrer pendant que le serveur renvoie la séance à jour.
  const [submitted, setSubmitted] = useState<string | null>(null);
  // La séance a changé sur le serveur (enregistrée, déplacée, autre date) : la fiche reprend ses
  // valeurs, sur place.
  const signature = JSON.stringify([initial, occurrence]);
  const [synced, setSynced] = useState(signature);
  if (synced !== signature) {
    setSynced(signature);
    setFields(b);
    setSubmitted(null);
    setProblem(null);
    setAsking(false);
  }
  // La ligne d'aide : la première fois seulement (retenue sur cet appareil ; jamais côté serveur).
  const seenHelp = useSyncExternalStore(noSubscription, readHelpSeen, () => true);
  const [helpDismissed, setHelpDismissed] = useState(false);
  const help = !seenHelp && !helpDismissed;
  const dismissHelp = () => {
    setHelpDismissed(true);
    try {
      window.localStorage.setItem(HELP_KEY, "1");
    } catch {
      // Stockage indisponible : l'aide reviendra, sans gêner.
    }
  };

  const duration = toMinutes(f.end) - toMinutes(f.start);
  // La règle : celle de la série (« Personnalisé » gardé tel quel) ; une séance unique qui se met à
  // revenir suit la date choisie (« chaque jeudi » si on la met un jeudi).
  const rule: RecurrenceRule | null =
    f.choice === "never"
      ? null
      : f.choice === "custom"
        ? initialRuleValue
        : presetRule(f.choice, wasSeries ? initial.startsOn : f.date);
  // Séance unique, ou série remise à « Jamais » : la date et l'heure choisies sont les siennes (pas de
  // « seulement cette date »).
  const ownDate = !wasSeries || rule === null;
  const timeProblem = allDay
    ? null
    : Number.isNaN(duration) || duration < 15
      ? "La fin doit venir au moins 15 min après le début."
      : duration > 8 * 60
        ? "Une séance dure 8 h au plus."
        : null;
  const whenDirty = occurrence !== null && (f.date !== b.date || (!allDay && f.start !== b.start));
  const seriesDirty =
    f.title.trim() !== b.title ||
    f.kind !== b.kind ||
    f.location !== b.location ||
    f.discipline !== b.discipline ||
    f.alert !== b.alert ||
    f.price !== b.price ||
    f.method !== b.method ||
    f.notes !== b.notes ||
    f.endsOn !== b.endsOn ||
    f.choice !== b.choice ||
    (f.kind === "individual"
      ? f.athleteId !== b.athleteId
      : !sameIds(f.athleteIds, b.athleteIds)) ||
    (!allDay && duration !== initialDuration);
  const dirty = whenDirty || seriesDirty;
  const snapshot = JSON.stringify(f);
  const unsaved = dirty && snapshot !== submitted;
  const needsAthlete = f.kind === "individual" && !f.athleteId;

  const reset = () => {
    setFields(b);
    setProblem(null);
  };

  // Individuelle <-> collective (en haut de la fenêtre) : le sportif devient l'inscrit, ou l'unique
  // inscrit devient le sportif (sinon, on le choisit).
  const changeKind = (next: Kind) =>
    setFields((current) =>
      next === current.kind
        ? current
        : next === "group"
          ? {
              ...current,
              kind: "group",
              athleteIds: current.athleteId ? [current.athleteId] : current.athleteIds,
            }
          : {
              ...current,
              kind: "individual",
              athleteId:
                current.athleteIds.length === 1 ? current.athleteIds[0] : current.athleteId,
            },
    );

  // Ce que la fiche enverra : les valeurs de la série, avec les changements en cours. La 2e alerte, la
  // TVA et le reste restent tels quels.
  const values = (): SessionFormInput => {
    const alerts = [...(f.alert ? [Number(f.alert)] : []), ...alerts0.slice(1)];
    const methodChanged = f.method !== b.method;
    return {
      ...initial,
      kind: f.kind,
      title: f.title.trim() || initial.title,
      location: f.location,
      startsOn: ownDate ? f.date : initial.startsOn,
      startTime: ownDate && !allDay ? f.start : initial.startTime,
      durationMinutes: String(allDay || timeProblem ? initialDuration : duration),
      alerts: alerts.join(","),
      repeatsWeekly: rule !== null,
      recurrence: rule ? JSON.stringify(normalizeRule(rule)) : "",
      endsOn: rule ? f.endsOn : "",
      athleteId: f.kind === "individual" ? f.athleteId : "",
      athleteIds: f.kind === "group" ? f.athleteIds : [],
      discipline: f.discipline,
      price: f.price,
      paymentMethod: f.method,
      vatIncluded:
        methodChanged && initial.applyVat
          ? defaultVatIncluded(f.method as "cash" | "transfer")
          : initial.vatIncluded,
      notes: f.notes,
    };
  };

  const save = (scope: "single" | "series" = "single") => {
    setAsking(false);
    setProblem(null);
    const sent = snapshot;
    startTransition(async () => {
      if (seriesDirty || (whenDirty && ownDate)) {
        const result = await update({ error: null, attempt: 0, values: null }, formData(values()));
        if (result.error) {
          setProblem(result.error);
          return;
        }
      }
      if (whenDirty && !ownDate && occurrence) {
        const result = await move({
          sessionId,
          originalDate: occurrence.originalDate,
          newDate: f.date,
          newTime: allDay ? "00:00" : f.start,
          scope,
        });
        if (!result.ok) {
          setProblem(result.error ?? "La séance n'a pas pu être déplacée.");
          return;
        }
      }
      setSubmitted(sent);
      toast("Séance enregistrée.");
      if (whenDirty && f.date !== searchParams.get("date")) {
        refreshAt.current = f.date;
        router.replace(`${dateHrefPrefix}${f.date}`, { scroll: false });
      } else {
        // Même date (l'heure seule, ou rien de la date) : l'adresse ne change pas.
        router.refresh();
      }
    });
  };
  const onSave = () => {
    if (needsAthlete) {
      setProblem("Choisis le sportif de la séance.");
      return;
    }
    if (whenDirty && !ownDate && askScope) setAsking(true);
    else save("single");
  };
  // Le formulaire complet (inscrits, récurrence personnalisée…) reprend les changements en cours ; il
  // ne sait pas déplacer une seule date d'une série : celle-là s'enregistre d'abord.
  const openEditor = (field?: string) => {
    if (whenDirty && !ownDate && unsaved) {
      setProblem("Enregistre d'abord la nouvelle date ou heure, ou annule-la.");
      return;
    }
    if (needsAthlete) {
      setProblem("Choisis d'abord le sportif de la séance.");
      return;
    }
    edit(field, dirty ? values() : undefined);
  };
  // Le crayon du nom : le curseur à la fin du nom, prêt à écrire.
  const editTitle = () => {
    const input = titleInput.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  const recurrenceItems: PopupItem[] = [
    { kind: "option", value: "never", label: presetLabels.never },
    { kind: "separator" },
    ...RECURRENCE_PRESETS.map((option): PopupItem => ({
      kind: "option",
      value: option,
      label: presetLabels[option],
    })),
    { kind: "separator" },
    { kind: "option", value: "custom", label: `${presetLabels.custom}…` },
  ];
  const disciplineItems: PopupItem[] = [
    { kind: "option", value: "", label: "Non précisée" },
    ...SESSION_DISCIPLINES.map((value): PopupItem => ({
      kind: "option",
      value,
      label: disciplineLabels[value],
    })),
  ];
  const kindItems: PopupItem[] = (["individual", "group"] as const).map((value) => ({
    kind: "option",
    value,
    label: KIND_LABELS[value],
  }));
  const alertItems: PopupItem[] = [
    { kind: "option", value: "", label: "Aucune" },
    ...alertOptions(allDay).map((offset): PopupItem => ({
      kind: "option",
      value: String(offset),
      label: alertLabel(offset, allDay),
    })),
  ];
  const athleteItems: PopupItem[] = people.choices.map((choice): PopupItem => ({
    kind: "option",
    value: choice.id,
    label: choice.name,
  }));
  const person = people.choices.find((choice) => choice.id === f.athleteId) ?? null;
  const disciplineKey = f.discipline as Discipline | "";
  const disciplineLabel = disciplineKey ? disciplineLabels[disciplineKey] : "Non précisée";
  const disciplineBar = disciplineKey ? (
    <span
      aria-hidden
      className={`h-3.5 w-[3px] shrink-0 rounded-[2px] ${dotColor[disciplineKey]}`}
    />
  ) : null;
  const enrolledCount = f.athleteIds.length;
  const personChanged =
    f.kind !== b.kind || (f.kind === "individual" && f.athleteId !== b.athleteId);

  return (
    <>
      <span id={SESSION_WINDOW_TITLE} className="sr-only">
        {initial.title}
      </span>
      <div className="flex shrink-0 items-start gap-3 px-5 pt-5 pb-2 md:px-6">
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          {/* Le nom se change en le touchant ; le crayon le dit. Une copie invisible du nom donne la
              largeur du champ : le crayon suit le texte. */}
          <div className="flex min-w-0 items-center">
            <span className="-ml-1.5 inline-grid max-w-[calc(100%-2.25rem)] min-w-[4ch]">
              <span
                aria-hidden
                className={`${titleText} invisible col-start-1 row-start-1 overflow-hidden whitespace-pre`}
              >
                {f.title || " "}
              </span>
              <input
                ref={titleInput}
                aria-label="Nom de la séance"
                value={f.title}
                // Largeur propre d'un champ : 20 caractères par défaut ; 1 ici, la copie décide.
                size={1}
                maxLength={120}
                onChange={(event) => set("title", event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
                className={`${titleText} col-start-1 row-start-1 w-full min-w-0 rounded-[8px] bg-transparent text-text outline-none transition-colors duration-150 hover:bg-surface-2 focus:bg-surface-2`}
              />
            </span>
            <button
              type="button"
              aria-label="Modifier le nom"
              onClick={editTitle}
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-text"
            >
              <Pencil aria-hidden size={15} strokeWidth={1.8} />
            </button>
          </div>
          {/* La discipline et le type, aussi modifiables ici (le type, sauf paiement noté). */}
          <div className="flex flex-wrap items-center gap-1.5">
            <PopupSelect
              label="Discipline"
              valueLabel={disciplineLabel}
              muted={!disciplineKey}
              leading={disciplineBar}
              chip={chipOnBgClass}
              items={disciplineItems}
              selected={f.discipline}
              onSelect={(value) => set("discipline", value)}
            />
            <PopupSelect
              label="Type de séance"
              valueLabel={KIND_LABELS[f.kind]}
              chip={chipOnBgClass}
              items={kindItems}
              selected={f.kind}
              onSelect={(value) => changeKind(value as Kind)}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Fermer"
          className="grid size-[38px] shrink-0 place-items-center rounded-full bg-surface text-text inset-ring inset-ring-line transition-[background-color,scale] duration-150 hover:bg-surface-2 active:scale-[0.96]"
        >
          <X aria-hidden size={17} strokeWidth={2} />
        </button>
      </div>

      <div className="relative min-h-0 flex-auto overflow-x-hidden overflow-y-auto overscroll-contain px-5 pt-1.5 pb-5 md:px-6">
        <div className="flex flex-col gap-3 leading-[normal]">
          {help ? (
            <p className="flex items-center gap-2.5 rounded-[12px] bg-violet-soft px-3 py-2 text-[13px] text-text-2">
              <Hand aria-hidden size={16} strokeWidth={1.8} className="shrink-0 text-violet-text" />
              <span className="flex-1">
                Touche ce qui est en gris, ou le crayon du nom, pour le modifier.
              </span>
              <button
                type="button"
                onClick={dismissHelp}
                className="rounded-md px-1.5 py-1 text-[13px] font-bold text-violet-text"
              >
                Compris
              </button>
            </p>
          ) : null}
          {problem ? (
            <p
              role="alert"
              className="rounded-[12px] bg-alert-soft px-3 py-2 text-[13.5px] text-alert"
            >
              {problem}
            </p>
          ) : null}

          <section aria-label="Cette séance" className={card}>
            {occurrence ? (
              <>
                {badges ? (
                  <p className="flex flex-wrap items-center gap-2 pt-0.5 pb-1">{badges}</p>
                ) : null}
                <div className={row}>
                  <span className={rowLabel}>Date</span>
                  <DateChip
                    label="Date"
                    value={f.date}
                    long
                    big
                    onChange={(value) => set("date", value)}
                  />
                </div>
                <div className={row}>
                  <span className={rowLabel}>Heure</span>
                  {allDay ? (
                    <span className="text-[17px] font-semibold text-violet-text lg:text-[15px]">
                      Toute la journée
                    </span>
                  ) : (
                    <span className="flex flex-wrap items-center justify-end gap-1.5">
                      {/* Toutes les minutes (7:36 comme 7:30) : au clavier ou au sélecteur. */}
                      <input
                        type="time"
                        aria-label="Début"
                        value={f.start}
                        step={60}
                        onChange={(event) => {
                          // La durée suit : la fin se décale avec le début.
                          const next = event.target.value;
                          const shift = toMinutes(next) - toMinutes(f.start);
                          const end =
                            Number.isNaN(shift) || Number.isNaN(toMinutes(f.end))
                              ? f.end
                              : toTime(
                                  Math.min(Math.max(toMinutes(f.end) + shift, 0), 24 * 60 - 1),
                                );
                          setFields((current) => ({ ...current, start: next, end }));
                        }}
                        className={`${bigChipClass} ${timeChipClass}`}
                      />
                      <span aria-hidden className="text-muted">
                        –
                      </span>
                      <input
                        type="time"
                        aria-label="Fin"
                        value={f.end}
                        step={60}
                        onChange={(event) => set("end", event.target.value)}
                        className={`${bigChipClass} ${timeChipClass}`}
                      />
                    </span>
                  )}
                </div>
                {timeProblem ? <p className="pb-1 text-[13px] text-alert">{timeProblem}</p> : null}
              </>
            ) : null}
            <div className={row}>
              <span className={rowLabel}>Lieu</span>
              <label className={`${chipClass} max-w-[60%] gap-1.5`}>
                <MapPin aria-hidden size={14} strokeWidth={1.8} className="shrink-0 text-muted" />
                <input
                  aria-label="Lieu"
                  value={f.location}
                  maxLength={120}
                  placeholder="Ajouter"
                  onChange={(event) => set("location", event.target.value)}
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
                />
              </label>
            </div>
            <div className={row}>
              <span className={rowLabel}>Récurrence</span>
              <PopupSelect
                label="Récurrence"
                valueLabel={presetLabels[f.choice]}
                muted={f.choice === "never"}
                items={recurrenceItems}
                selected={f.choice}
                onSelect={(value) => {
                  if (value === "custom") return openEditor("repeat");
                  set("choice", value as Choice);
                }}
              />
            </div>
            {rule ? (
              <div className={row}>
                <span className={rowLabel}>Jusqu&apos;au</span>
                {/* Sans date : « Sans fin » ; le calendrier du système s'ouvre au toucher, son bouton
                    « Effacer » remet « Sans fin ». */}
                <DateChip
                  label="Fin de la répétition"
                  value={f.endsOn}
                  min={ownDate ? f.date : initial.startsOn}
                  long
                  placeholder="Sans fin"
                  onChange={(value) => set("endsOn", value)}
                />
              </div>
            ) : null}
          </section>

          {f.kind === "individual" ? (
            // Le sportif se change par sa puce ; la flèche ouvre sa fiche.
            <div className={box}>
              <Avatar name={person?.name ?? "?"} size="sm" photoPath={person?.photoPath} />
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="text-[12px] text-muted">Sportif</span>
                <PopupSelect
                  label="Sportif"
                  valueLabel={person?.name ?? "Choisir un sportif"}
                  muted={!person}
                  items={athleteItems}
                  selected={f.athleteId}
                  onSelect={(value) => set("athleteId", value)}
                  search={athleteItems.length > 8}
                />
              </span>
              {person ? (
                <Link
                  href={`${people.hrefPrefix}${person.id}`}
                  replace
                  aria-label={`Fiche de ${person.name}`}
                  className="grid size-10 shrink-0 place-items-center rounded-full text-faint transition-colors duration-150 hover:bg-surface-2 hover:text-text"
                >
                  <ChevronRight aria-hidden size={16} strokeWidth={2} />
                </Link>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openEditor("athletes")}
              className={`${box} text-left hover:inset-ring-violet-line`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[12px] text-muted">Participants</span>
                <span className="truncate text-[14px] font-semibold">
                  {enrolledCount === 0
                    ? "Aucun inscrit"
                    : `${enrolledCount} inscrit${enrolledCount > 1 ? "s" : ""}`}
                </span>
              </span>
              <ChevronRight aria-hidden size={15} strokeWidth={2} className="shrink-0 text-faint" />
            </button>
          )}
          {/* Type ou sportif changé : ce que ça ne change pas (paiements notés) et ce que ça touche
              (programmes publiés reliés). */}
          {personChanged && (people.paymentsNoted || people.programNote) ? (
            <div className="-mt-1.5 flex flex-col gap-1 px-1 text-[12.5px] leading-[1.45] text-muted">
              {people.paymentsNoted ? (
                <p>
                  {
                    "Les paiements déjà notés pour cette séance ne changent pas\u00a0: ils restent au nom de qui a payé."
                  }
                </p>
              ) : null}
              {people.programNote ? <p>{people.programNote}</p> : null}
            </div>
          ) : null}

          <section aria-label="Prix et paiement" className={card}>
            <h3 className={cardTitle}>Prix et paiement</h3>
            <div className={row}>
              <span className={rowLabel}>Prix</span>
              <span className="flex flex-wrap items-center justify-end gap-1.5">
                <label className={`${chipClass} gap-1`}>
                  <input
                    aria-label="Prix"
                    inputMode="decimal"
                    autoComplete="off"
                    value={f.price}
                    placeholder="0"
                    onChange={(event) => set("price", event.target.value)}
                    className="w-14 bg-transparent text-right outline-none placeholder:text-faint"
                  />
                  <span className="text-muted">{currencySymbol(currency)}</span>
                </label>
                <span
                  role="radiogroup"
                  aria-label="Paiement"
                  className="grid grid-cols-2 rounded-[10px] bg-dlg-segment p-0.5"
                >
                  {(["transfer", "cash"] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={f.method === option}
                      onClick={() => set("method", option)}
                      className={`h-8 rounded-[8px] px-3 text-[13.5px] font-semibold transition-colors duration-150 ${
                        f.method === option
                          ? "bg-dlg-segment-active text-text shadow-sm"
                          : "text-muted hover:text-text"
                      }`}
                    >
                      {option === "transfer" ? "Virement" : "Espèces"}
                    </button>
                  ))}
                </span>
              </span>
            </div>
            {payments}
          </section>

          <section aria-label="Détails" className={card}>
            <h3 className={cardTitle}>Détails</h3>
            <div className={row}>
              <span className={rowLabel}>Discipline</span>
              <PopupSelect
                label="Discipline"
                valueLabel={disciplineLabel}
                muted={!disciplineKey}
                items={disciplineItems}
                selected={f.discipline}
                onSelect={(value) => set("discipline", value)}
              />
            </div>
            <div className={row}>
              <span className={rowLabel}>Alerte</span>
              <PopupSelect
                label="Alerte"
                valueLabel={f.alert ? alertLabel(Number(f.alert), allDay) : "Aucune"}
                muted={!f.alert}
                items={alertItems}
                selected={f.alert}
                onSelect={(value) => set("alert", value)}
              />
            </div>
            <label className="flex flex-col gap-1.5 py-2">
              <span className={rowLabel}>Note</span>
              <textarea
                aria-label="Note"
                value={f.notes}
                maxLength={500}
                rows={2}
                placeholder="Ajouter une note"
                onChange={(event) => set("notes", event.target.value)}
                className="w-full resize-none rounded-[10px] bg-dlg-tile px-3 py-2 text-[15px] leading-[1.45] text-text outline-none placeholder:text-faint focus:inset-ring-[1.5px] focus:inset-ring-violet/60 lg:text-[14px]"
              />
            </label>
          </section>

          {extra}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-line bg-bg px-4 pt-3 pb-[18px] md:px-6 md:py-3">
        {footerStart}
        <span className="flex-1" />
        {unsaved ? (
          <>
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-11 items-center rounded-[12px] px-3.5 text-[14px] font-medium text-text-2 transition-colors duration-150 hover:bg-surface-2 md:h-10"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={pending || timeProblem !== null}
              onClick={onSave}
              className="inline-flex h-11 items-center rounded-[12px] bg-cta px-4 text-[14px] font-semibold text-on-cta transition-[scale,opacity] duration-150 active:scale-[0.97] disabled:opacity-50 md:h-10"
            >
              {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
          </>
        ) : (
          <>
            {writeButton}
            <button
              type="button"
              onClick={() => openEditor()}
              className="inline-flex h-11 items-center gap-1.5 rounded-[12px] bg-cta px-4 text-[14px] font-medium text-on-cta transition-[scale] duration-150 active:scale-[0.97] md:h-10"
            >
              <Pencil aria-hidden size={15} strokeWidth={1.8} />
              Tout modifier
            </button>
          </>
        )}
      </div>

      <ActionMenu
        open={asking}
        onClose={() => setAsking(false)}
        title={`Déplacer « ${f.title.trim() || initial.title} »`}
        items={
          occurrence
            ? [
                {
                  label: `Seulement le ${dayLabel(occurrence.originalDate)}`,
                  icon: CalendarDays,
                  onSelect: () => save("single"),
                },
                {
                  label: `Toute la série · chaque ${weekdayLong.format(new Date(`${f.date}T00:00:00Z`))}${
                    allDay ? ", toute la journée" : ` à ${f.start}`
                  }`,
                  icon: Repeat,
                  onSelect: () => save("series"),
                },
              ]
            : []
        }
      />
    </>
  );
}
