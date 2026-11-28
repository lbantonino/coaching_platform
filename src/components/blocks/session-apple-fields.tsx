"use client";

import {
  Bell,
  Check,
  ChevronRight,
  Dumbbell,
  MapPin,
  Plus,
  Search,
  User,
  Users,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import Link from "next/link";

import { useMoney } from "@/components/blocks/money-context";
import { Avatar } from "@/components/ui/avatar";
import {
  MobileActionBar,
  mobileActionPrimaryClass,
  mobileActionSecondaryClass,
} from "@/components/ui/mobile-action-bar";
import { currencySymbol } from "@/domain/billing/money";
import { parseAmount } from "@/domain/billing/payments";
import { foldText } from "@/domain/documents/documents";
import {
  RECURRENCE_PRESETS,
  describeRule,
  normalizeRule,
  presetLabels,
  presetOf,
  presetRule,
  weeklyRule,
  type RecurrenceRule,
} from "@/domain/sessions/recurrence";
import { alertLabel, alertOptions, parseAlerts } from "@/domain/sessions/alerts";
import { disciplineLabels, type Discipline } from "@/domain/training/discipline";
import {
  defaultVatIncluded,
  formatDuration,
  type SessionFormInput,
  type SessionKind,
} from "@/features/sessions/schemas";

import {
  CustomRule,
  DateChip,
  MAX_DURATION,
  MIN_DURATION,
  MacCheck,
  MenuRow,
  OptionRow,
  PopupSelect,
  SubHeader,
  Switch,
  cardClass,
  chipClass,
  formatDay,
  initialRule,
  openPicker,
  recurrenceSentence,
  rowClass,
  sectionTitleClass,
  segmentClass,
  segmentedClass,
  timeChipClass,
  toMinutes,
  toTime,
  type Athlete,
  type Layout,
  type PopupItem,
} from "./session-apple-parts";
import {
  SESSION_DISCIPLINES,
  paidAmount,
  priceSentence,
  useSessionVat,
} from "./session-form-parts";

// « Nouvelle séance » façon Calendrier d'Apple (D-204, maquette validée par Antonino le 24/11/2026 :
// docs/design/maquettes/2026-11-24-nouvelle-seance-apple/). Téléphone (et fenêtre centrée) : feuille
// du bas, ✕, bascule Individuelle / Collective, ✓ ; cartes groupées (Titre ; Début, Fin, Récurrence ;
// Lieu ; Sportif ; Options ; Paiement ; Note) ; les listes (Récurrence, Personnalisé, Fin de la
// répétition, Sportif, Discipline) s'ouvrent DANS la feuille, comme sur l'iPhone. Ordinateur : bulle
// accrochée au créneau, comme le Mac : titre sélectionné, lieu, libellés à gauche, menus déroulants,
// « Échap pour annuler » et « Ajouter ». Mêmes champs envoyés et mêmes règles que l'ancienne fenêtre :
// seule la forme change (action serveur, TVA, nouveau sportif de D-35, D-52, D-163).

type Screen =
  "main" | "repeat" | "custom" | "repeat-end" | "athletes" | "discipline" | "alert" | "alert2";

// Ce que la grille de l'agenda montre pendant la saisie (séance provisoire, ordinateur).
export type SessionDraft = {
  date: string;
  time: string;
  duration: number;
  title: string;
  allDay: boolean;
};

const NEW_ATHLETE = "__new__";
// Fenêtre d'une séance (28/11/2026) : la ligne touchée dans la fiche ouvre le formulaire sur son champ.
// Téléphone : les listes s'ouvrent directement (comme un appui sur la ligne) ; sinon, le champ prend le
// focus.
const SHEET_SCREENS: Record<string, Screen> = {
  repeat: "repeat",
  discipline: "discipline",
  alerts: "alert",
};
const FOCUS_TARGETS: Record<string, string> = {
  title: '[aria-label="Titre"]',
  location: '[aria-label="Lieu"]',
  when: '[aria-label="Heure de début"], [aria-label="Date de début"]',
  price: '[data-field="price"] input, [aria-label^="Prix"]',
  notes: '[aria-label="Note du coach"]',
  discipline: '[aria-label^="Discipline"]',
  alerts: '[aria-label^="Alerte"]',
  repeat: '[aria-label^="Récurrence"]',
  // Bulle : le premier sportif à cocher ; feuille : la ligne des inscrits.
  athletes:
    '[role="group"][aria-label^="Sportifs inscrits"] button, button[aria-label^="Sportifs inscrits"]',
};
// Récapitulatif de la page « Modifier » : « Chaque jeudi, 07:00 » ou « Jeu. 10 sept., 07:00 ».
const RECAP_WEEKDAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "UTC" });
const RECAP_DAY = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function SessionAppleFields({
  formAction,
  pending,
  error,
  values: v,
  athletes,
  submitLabel,
  onCancel,
  layout,
  onDraft,
  cancelHref = "",
  athletesPath = "",
  footer,
  locked = false,
  focusField,
  notice,
}: {
  formAction: (formData: FormData) => void;
  pending: boolean;
  error: string | null;
  values: SessionFormInput;
  athletes: Athlete[];
  submitLabel: string;
  onCancel: () => void;
  layout: Layout;
  onDraft?: (draft: SessionDraft) => void;
  // Page « Modifier la séance » : retour (Annuler), chemin des fiches (« Voir la fiche ») et bloc de
  // suppression (formulaire de l'action serveur, rendu par la page).
  cancelHref?: string;
  athletesPath?: string;
  footer?: ReactNode;
  // Fenêtre d'une séance de l'agenda (28/11/2026) : la séance existe ; son type et le sportif d'une
  // séance individuelle ne changent pas, « Enregistrer » revient à la fiche de la fenêtre.
  locked?: boolean;
  // Champ touché dans la fiche de la fenêtre : le formulaire s'ouvre dessus (FOCUS_TARGETS).
  focusField?: string;
  // Une phrase en tête du formulaire (« Ces changements valent pour toute la série… »).
  notice?: string;
}) {
  const formId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const { currency, format } = useMoney();
  const vat = useSessionVat(v);
  const popover = layout === "popover";

  const [screen, setScreen] = useState<Screen>(() => {
    if (layout !== "sheet" || !focusField) return "main";
    if (focusField === "athletes") return v.kind === "group" ? "athletes" : "main";
    return SHEET_SCREENS[focusField] ?? "main";
  });
  const [kind, setKind] = useState<SessionKind>(v.kind === "group" ? "group" : "individual");
  const [title, setTitle] = useState(v.title);
  const [location, setLocation] = useState(v.location);
  const [startsOn, setStartsOn] = useState(v.startsOn);
  const [startTime, setStartTime] = useState(v.startTime);
  const [duration, setDuration] = useState(Number(v.durationMinutes) || 60);
  const [allDay, setAllDay] = useState(v.allDay === true);
  // Alertes (D-205) : deux au plus ; « Jour entier » a ses propres choix, on repart de zéro.
  const [alerts, setAlerts] = useState<number[]>(
    () => parseAlerts(v.alerts ?? "", v.allDay === true) ?? [],
  );
  const toggleAllDay = (next: boolean) => {
    setAllDay(next);
    setAlerts([]);
  };
  const [rule, setRule] = useState<RecurrenceRule | null>(() => initialRule(v));
  const [endsOn, setEndsOn] = useState(v.endsOn);
  const [athleteId, setAthleteId] = useState(v.athleteId);
  const [newClient, setNewClient] = useState(v.newClient);
  const [newAthleteName, setNewAthleteName] = useState(v.newAthleteName);
  const [athleteIds, setAthleteIds] = useState<string[]>(v.athleteIds);
  const [discipline, setDiscipline] = useState(v.discipline);
  const [price, setPrice] = useState(v.price);
  const [paymentMethod, setPaymentMethod] = useState(v.paymentMethod || "transfer");
  const [notes, setNotes] = useState(v.notes);
  const [search, setSearch] = useState("");

  // Ordinateur : le titre est déjà sélectionné, comme le Calendrier du Mac (sauf modification d'un
  // autre champ, touché dans la fenêtre de la séance).
  useEffect(() => {
    if (popover && !focusField) titleRef.current?.select();
  }, [popover, focusField]);
  useEffect(() => {
    const selector = focusField ? FOCUS_TARGETS[focusField] : undefined;
    if (!selector) return;
    const target = document.getElementById(formId)?.querySelector<HTMLElement>(selector);
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
    if (target instanceof HTMLInputElement && target.type === "text") target.select();
    // Une seule fois, à l'ouverture du formulaire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = toMinutes(startTime);
  const end = start + duration;
  const endTime = Number.isNaN(start) ? "" : toTime(Math.min(end, 24 * 60 - 1));
  const timeProblem = allDay
    ? null
    : Number.isNaN(start)
      ? "Indique l'heure de début."
      : duration < MIN_DURATION
        ? "La fin doit venir au moins 15 min après le début."
        : duration > MAX_DURATION
          ? "Une séance dure 8 h au plus."
          : end > 24 * 60
            ? "La séance doit finir avant minuit."
            : null;
  const preset = presetOf(rule, startsOn);
  const priceCents = parseAmount(price);
  const athleteName = athletes.find((athlete) => athlete.id === athleteId)?.name ?? null;
  // Séance individuelle sans titre : le nom du sportif (décision du 24/11, maquette validée).
  const fallbackTitle =
    kind === "individual" ? (newClient ? newAthleteName.trim() : (athleteName ?? "")) : "";
  const sentTitle = title.trim() || fallbackTitle;
  const sentence = rule ? recurrenceSentence(rule, startsOn, endsOn || null) : null;
  const disciplineLabel = discipline ? disciplineLabels[discipline as Discipline] : "Non précisée";
  const alertValue = (index: 0 | 1) =>
    alerts[index] === undefined ? "Aucune" : alertLabel(alerts[index], allDay);
  // « Aucune » efface aussi la 2e alerte ; la 2e ne reprend pas la 1re.
  const chooseAlert = (index: 0 | 1, value: string) => {
    if (index === 0) setAlerts(value === "" ? [] : [Number(value), ...alerts.slice(1)]);
    else setAlerts(value === "" ? alerts.slice(0, 1) : [alerts[0], Number(value)]);
  };
  const alertChoices = (index: 0 | 1) =>
    alertOptions(allDay).filter((offset) => index === 0 || offset !== alerts[0]);
  const alertHint = "L'alerte arrive en notification sur ton téléphone.";
  const enrolledLabel =
    athleteIds.length === 0
      ? "Aucun"
      : `${athleteIds.length} inscrit${athleteIds.length > 1 ? "s" : ""}`;
  const priceLabel = kind === "group" ? "Prix pour toute la séance" : "Prix de la séance";
  const paidCents = priceCents === null ? null : paidAmount(priceCents, vat);
  const withVat = Boolean(vat.rate);
  // Séance collective avec des inscrits : le prix de la séance, et ce que paie chacun.
  const priceHint =
    priceCents === null || paidCents === null
      ? "Sans prix, la séance ne compte pas dans l'encaissé."
      : kind === "group" && athleteIds.length > 0
        ? `${format(paidCents)}${withVat ? " TTC" : ""} pour la séance, soit ${format(
            Math.round(paidCents / athleteIds.length),
          )} par inscrit${withVat ? "" : ", sans TVA"}.`
        : priceSentence(priceCents, vat, format);

  // La grille de l'agenda suit la saisie (séance provisoire à son heure, avec son titre).
  useEffect(() => {
    onDraft?.({ date: startsOn, time: startTime, duration, title: sentTitle, allDay });
  }, [onDraft, startsOn, startTime, duration, sentTitle, allDay]);

  // Changer le début garde « chaque semaine » (ou « chaque mois »…) sur le nouveau jour ; une règle
  // personnalisée reste telle quelle (comme Apple).
  const changeStartsOn = (next: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
    if (rule && preset !== "custom" && preset !== "never") setRule(presetRule(preset, next));
    setStartsOn(next);
  };
  const changeEndTime = (next: string) => {
    const minutes = toMinutes(next);
    if (!Number.isNaN(minutes) && !Number.isNaN(start)) setDuration(minutes - start);
  };
  const chooseRecurrence = (value: string) => {
    if (value === "never") setRule(null);
    else if (value === "custom") {
      if (!rule) setRule(weeklyRule(startsOn));
      setScreen("custom");
    } else setRule(presetRule(value as (typeof RECURRENCE_PRESETS)[number], startsOn));
  };
  const chooseAthlete = (value: string) => {
    if (value === NEW_ATHLETE) {
      setNewClient(true);
      setNewAthleteName((current) => current || search.trim());
    } else {
      setNewClient(false);
      setAthleteId(value);
    }
  };
  const toggleEnrolled = (id: string) =>
    setAthleteIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  const choosePayment = (method: "transfer" | "cash") => {
    setPaymentMethod(method);
    vat.setIncluded(defaultVatIncluded(method));
  };

  const submitDisabled = pending || timeProblem !== null;

  const hidden = (
    <>
      <input type="hidden" name="stay" value="1" />
      {locked ? <input type="hidden" name="window" value="1" /> : null}
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="title" value={sentTitle} />
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="startsOn" value={startsOn} />
      <input type="hidden" name="startTime" value={startTime} />
      <input type="hidden" name="durationMinutes" value={String(duration)} />
      {allDay ? <input type="hidden" name="allDay" value="on" /> : null}
      <input type="hidden" name="alerts" value={alerts.join(",")} />
      {rule ? <input type="hidden" name="repeatsWeekly" value="on" /> : null}
      <input
        type="hidden"
        name="recurrence"
        value={rule ? JSON.stringify(normalizeRule(rule)) : ""}
      />
      <input type="hidden" name="endsOn" value={rule ? endsOn : ""} />
      {kind === "individual" ? (
        <>
          <input type="hidden" name="athleteId" value={newClient ? "" : athleteId} />
          {newClient ? <input type="hidden" name="newClient" value="on" /> : null}
          <input type="hidden" name="newAthleteName" value={newClient ? newAthleteName : ""} />
        </>
      ) : (
        athleteIds.map((id) => <input key={id} type="hidden" name="athleteIds" value={id} />)
      )}
      <input type="hidden" name="discipline" value={discipline} />
      <input type="hidden" name="price" value={price} />
      <input type="hidden" name="paymentMethod" value={paymentMethod} />
      {vat.apply ? <input type="hidden" name="applyVat" value="on" /> : null}
      <input type="hidden" name="vatRate" value={vat.rateText} />
      {vat.included ? <input type="hidden" name="vatIncluded" value="on" /> : null}
      <input type="hidden" name="notes" value={notes} />
    </>
  );

  // --- Pièces communes aux deux formes -----------------------------------------------------------
  const kindSwitch = locked ? (
    <span
      className={`text-text-2 ${popover ? "text-[14px]" : "flex-1 text-center text-[16px] font-semibold text-text"}`}
    >
      {popover ? (kind === "group" ? "Collective" : "Individuelle") : "Modifier la séance"}
    </span>
  ) : (
    <div
      role="radiogroup"
      aria-label="Type de séance"
      className={`${segmentedClass} min-w-0 grid-cols-2 ${popover ? "h-8 w-fit" : "h-11 flex-1 rounded-[12px] p-1"}`}
    >
      {(["individual", "group"] as const).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={kind === option}
          onClick={() => setKind(option)}
          className={`${segmentClass(kind === option)} ${popover ? "text-[13.5px]" : "rounded-[9px] text-[15px]"}`}
        >
          {option === "individual" ? "Individuelle" : "Collective"}
        </button>
      ))}
    </div>
  );
  const startTimeInput = (
    <input
      type="time"
      aria-label="Heure de début"
      value={startTime}
      required
      step={60}
      onChange={(event) => setStartTime(event.target.value)}
      onClick={openPicker}
      className={`${chipClass} ${timeChipClass}`}
    />
  );
  const endTimeInput = (
    <input
      type="time"
      aria-label="Heure de fin"
      aria-invalid={timeProblem !== null}
      value={endTime}
      step={60}
      onChange={(event) => changeEndTime(event.target.value)}
      onClick={openPicker}
      className={`${chipClass} ${timeChipClass} ${timeProblem ? "text-alert line-through" : ""}`}
    />
  );
  const priceInput = (
    <input
      aria-label={priceLabel}
      inputMode="decimal"
      autoComplete="off"
      placeholder={popover ? "65" : "Ex. : 65"}
      value={price}
      onChange={(event) => setPrice(event.target.value)}
      className={`${chipClass} w-24 text-right font-normal lg:w-20`}
    />
  );
  const paymentSwitch = (
    <span
      role="radiogroup"
      aria-label="Paiement"
      className={`${segmentedClass} grid-cols-2 ${popover ? "h-8" : "h-9"}`}
    >
      {(
        [
          ["transfer", "Virement"],
          ["cash", "Espèces"],
        ] as const
      ).map(([method, label]) => (
        <button
          key={method}
          type="button"
          role="radio"
          aria-checked={paymentMethod === method}
          onClick={() => choosePayment(method)}
          className={`${segmentClass(paymentMethod === method)} ${popover ? "text-[13px]" : "text-[14px]"}`}
        >
          {label}
        </button>
      ))}
    </span>
  );
  const vatRateInput = (
    <span className="flex items-center gap-1.5">
      <input
        id={`${formId}-vat`}
        aria-label="Taux de TVA"
        inputMode="decimal"
        autoComplete="off"
        value={vat.rateText}
        onChange={(event) => vat.setRateText(event.target.value)}
        className={`${chipClass} w-20 text-right font-normal lg:w-16`}
      />
      <span className="text-[15px] text-muted lg:text-[13.5px]">%</span>
    </span>
  );
  const timeNote = timeProblem ? (
    <p className={`text-[13px] text-alert ${popover ? "" : "-mt-1 px-4"}`}>{timeProblem}</p>
  ) : null;
  // Réponse du serveur en tête du contenu : visible sans défiler.
  const noticeLine = notice ? (
    <p className="text-[12.5px] leading-[1.45] text-muted">{notice}</p>
  ) : null;
  const errorBanner = error ? (
    <p
      role="alert"
      className="rounded-[12px] bg-alert-soft px-4 py-3 text-[14px] leading-[1.4] font-medium text-alert lg:text-[13px]"
    >
      {error}
    </p>
  ) : null;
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

  // --- Téléphone : sous-écrans de la feuille ------------------------------------------------------
  const back = () => setScreen("main");
  const subScreens: Record<Exclude<Screen, "main">, ReactNode> = {
    repeat: (
      <>
        <SubHeader title="Récurrence" onBack={back} />
        <div role="menu" aria-label="Récurrence" className={`${cardClass} mx-4`}>
          <OptionRow
            label={presetLabels.never}
            selected={preset === "never"}
            onSelect={() => {
              chooseRecurrence("never");
              back();
            }}
          />
          {RECURRENCE_PRESETS.map((option) => (
            <OptionRow
              key={option}
              label={presetLabels[option]}
              selected={preset === option}
              onSelect={() => {
                chooseRecurrence(option);
                back();
              }}
            />
          ))}
          <OptionRow
            label={`${presetLabels.custom}…`}
            selected={preset === "custom"}
            onSelect={() => chooseRecurrence("custom")}
            trailing={<ChevronRight aria-hidden size={16} className="text-muted" />}
          />
        </div>
      </>
    ),
    custom: rule ? (
      <CustomRule rule={rule} startsOn={startsOn} onChange={setRule} onBack={back} layout="sheet" />
    ) : null,
    "repeat-end": (
      <>
        <SubHeader title="Fin de la répétition" onBack={back} />
        <div role="menu" aria-label="Fin de la répétition" className={`${cardClass} mx-4`}>
          <OptionRow
            label="Jamais"
            selected={endsOn === ""}
            onSelect={() => {
              setEndsOn("");
              back();
            }}
          />
          <div className={rowClass}>
            <span className="text-[16px] text-text">À une date</span>
            <DateChip
              label="Date de fin de la répétition"
              value={endsOn}
              min={startsOn}
              onChange={setEndsOn}
            />
          </div>
        </div>
      </>
    ),
    athletes: (
      <>
        <SubHeader title={kind === "individual" ? "Sportif" : "Sportifs inscrits"} onBack={back} />
        <div className="mx-4 flex flex-col gap-3">
          <label className="flex h-11 items-center gap-2.5 rounded-[12px] bg-surface px-3.5 text-muted inset-ring inset-ring-line focus-within:inset-ring-[1.5px] focus-within:inset-ring-violet">
            <Search aria-hidden size={17} strokeWidth={2} className="shrink-0" />
            <input
              type="search"
              aria-label="Rechercher un sportif"
              placeholder="Rechercher"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-text outline-none placeholder:text-faint"
            />
          </label>
          <div
            role="menu"
            aria-label={kind === "individual" ? "Sportif" : "Sportifs inscrits"}
            className={`${cardClass} max-h-[50dvh] overflow-y-auto`}
          >
            {kind === "individual" ? (
              <OptionRow
                label="Nouveau sportif"
                selected={newClient}
                onSelect={() => {
                  chooseAthlete(NEW_ATHLETE);
                  back();
                }}
                trailing={<Plus aria-hidden size={16} className="text-violet" />}
              />
            ) : null}
            {athletes
              .filter((athlete) => foldText(athlete.name).includes(foldText(search.trim())))
              .map((athlete) =>
                kind === "individual" ? (
                  <OptionRow
                    key={athlete.id}
                    label={athlete.name}
                    selected={!newClient && athleteId === athlete.id}
                    onSelect={() => {
                      chooseAthlete(athlete.id);
                      back();
                    }}
                  />
                ) : (
                  <OptionRow
                    key={athlete.id}
                    multiple
                    label={athlete.name}
                    selected={athleteIds.includes(athlete.id)}
                    onSelect={() => toggleEnrolled(athlete.id)}
                  />
                ),
              )}
            {athletes.length === 0 ? (
              <p className="px-4 py-4 text-[14px] text-muted">
                Aucun sportif actif pour l&apos;instant.
              </p>
            ) : null}
          </div>
          {kind === "group" ? (
            <button
              type="button"
              onClick={back}
              className="inline-flex h-11 items-center justify-center rounded-[12px] bg-cta px-4 text-[15px] font-semibold text-on-cta"
            >
              OK
            </button>
          ) : null}
        </div>
      </>
    ),
    alert: (
      <>
        <SubHeader title="Alerte" onBack={back} />
        <div role="menu" aria-label="Alerte" className={`${cardClass} mx-4`}>
          <OptionRow
            label="Aucune"
            selected={alerts[0] === undefined}
            onSelect={() => {
              chooseAlert(0, "");
              back();
            }}
          />
          {alertChoices(0).map((offset) => (
            <OptionRow
              key={offset}
              label={alertLabel(offset, allDay)}
              selected={alerts[0] === offset}
              onSelect={() => {
                chooseAlert(0, String(offset));
                back();
              }}
            />
          ))}
        </div>
        <p className="mx-4 px-4 pt-2 text-[12.5px] leading-[1.45] text-muted">{alertHint}</p>
      </>
    ),
    alert2: (
      <>
        <SubHeader title="2e alerte" onBack={back} />
        <div role="menu" aria-label="2e alerte" className={`${cardClass} mx-4`}>
          <OptionRow
            label="Aucune"
            selected={alerts[1] === undefined}
            onSelect={() => {
              chooseAlert(1, "");
              back();
            }}
          />
          {alertChoices(1).map((offset) => (
            <OptionRow
              key={offset}
              label={alertLabel(offset, allDay)}
              selected={alerts[1] === offset}
              onSelect={() => {
                chooseAlert(1, String(offset));
                back();
              }}
            />
          ))}
        </div>
        <p className="mx-4 px-4 pt-2 text-[12.5px] leading-[1.45] text-muted">{alertHint}</p>
      </>
    ),
    discipline: (
      <>
        <SubHeader title="Discipline" onBack={back} />
        <div role="menu" aria-label="Discipline" className={`${cardClass} mx-4`}>
          <OptionRow
            label="Non précisée"
            selected={discipline === ""}
            onSelect={() => {
              setDiscipline("");
              back();
            }}
          />
          {SESSION_DISCIPLINES.map((option: Discipline) => (
            <OptionRow
              key={option}
              label={disciplineLabels[option]}
              selected={discipline === option}
              onSelect={() => {
                setDiscipline(option);
                back();
              }}
            />
          ))}
        </div>
      </>
    ),
  };

  // --- Téléphone : la feuille --------------------------------------------------------------------
  // --- Cartes de la feuille (téléphone) et de la page « Modifier la séance » -----------------------
  const titleCard = (
    <>
      <div className={cardClass}>
        <input
          ref={titleRef}
          aria-label="Titre"
          placeholder={fallbackTitle || "Titre (ex. : Coaching force)"}
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-[52px] w-full bg-transparent px-4 text-[17px] text-text outline-none lg:text-[15px] placeholder:text-faint"
        />
      </div>
    </>
  );
  const whenBlock = (
    <>
      <div className={cardClass}>
        <div className={rowClass}>
          <span className="text-[16px] lg:text-[14px] text-text">Début</span>
          <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            <DateChip label="Date de début" value={startsOn} onChange={changeStartsOn} />
            {allDay ? null : startTimeInput}
          </span>
        </div>
        <div className={rowClass}>
          <span className="flex shrink-0 flex-col whitespace-nowrap">
            <span className="text-[16px] lg:text-[14px] text-text">Fin</span>
            {timeProblem || allDay ? null : (
              <span className="text-[12.5px] text-muted">Durée : {formatDuration(duration)}</span>
            )}
          </span>
          <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            <span className={`${chipClass} text-text-2`}>{formatDay(startsOn)}</span>
            {allDay ? null : endTimeInput}
          </span>
        </div>
        <div className={rowClass}>
          <span className="text-[16px] lg:text-[14px] text-text">Jour entier</span>
          <Switch checked={allDay} onChange={toggleAllDay} label="Jour entier" />
        </div>
        <MenuRow
          label="Récurrence"
          value={presetLabels[preset]}
          muted={preset === "never"}
          onOpen={() => setScreen("repeat")}
        />
        {rule ? (
          <MenuRow
            label="Fin de la répétition"
            value={endsOn ? formatDay(endsOn) : "Jamais"}
            muted={!endsOn}
            onOpen={() => setScreen("repeat-end")}
          />
        ) : null}
      </div>
      {timeNote}
      {sentence ? (
        <p className="-mt-1 px-4 text-[12.5px] leading-[1.45] text-muted">{sentence}</p>
      ) : null}
    </>
  );
  const locationBlock = (
    <>
      <div>
        <p className={sectionTitleClass}>Lieu</p>
        <div className={cardClass}>
          <label className={rowClass}>
            <MapPin aria-hidden size={18} strokeWidth={1.8} className="shrink-0 text-muted" />
            <input
              aria-label="Lieu"
              placeholder="Ex. : piste, salle, parc"
              maxLength={120}
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              className="h-11 min-w-0 flex-1 bg-transparent text-[16px] lg:text-[14px] text-text outline-none placeholder:text-faint"
            />
          </label>
        </div>
      </div>
    </>
  );
  const athleteBlock = (
    <>
      <div>
        <p className={sectionTitleClass}>
          {kind === "individual" ? "Sportif" : "Sportifs inscrits"}
        </p>
        <div className={cardClass}>
          {kind === "group" ? (
            <MenuRow
              label="Sportifs inscrits"
              value={enrolledLabel}
              muted={athleteIds.length === 0}
              icon={<Users aria-hidden size={18} strokeWidth={1.8} className="text-muted" />}
              onOpen={() => setScreen("athletes")}
            />
          ) : locked ? (
            <div className={rowClass}>
              <User aria-hidden size={18} strokeWidth={1.8} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate text-[16px] text-text lg:text-[14px]">
                {athleteName ?? "Aucun sportif"}
              </span>
            </div>
          ) : newClient ? (
            <div className={rowClass}>
              <User aria-hidden size={18} strokeWidth={1.8} className="shrink-0 text-muted" />
              <input
                aria-label="Nom du nouveau sportif"
                placeholder="Nom du nouveau sportif"
                value={newAthleteName}
                maxLength={161}
                autoComplete="off"
                onChange={(event) => setNewAthleteName(event.target.value)}
                className="h-11 min-w-0 flex-1 bg-transparent text-[16px] lg:text-[14px] text-text outline-none placeholder:text-faint"
              />
            </div>
          ) : (
            <MenuRow
              label="Sportif"
              value={athleteName ?? "Choisir un sportif"}
              muted={!athleteName}
              valueOnly
              icon={<User aria-hidden size={18} strokeWidth={1.8} className="text-muted" />}
              onOpen={() => setScreen("athletes")}
            />
          )}
        </div>
        {kind === "individual" && newClient ? (
          <p className="px-4 pt-1.5 text-[12.5px] leading-[1.45] text-muted">
            Sa fiche est créée avec son nom, à compléter ensuite.{" "}
            <button
              type="button"
              onClick={() => setScreen("athletes")}
              className="font-semibold text-violet-text"
            >
              Choisir dans la liste
            </button>
          </p>
        ) : null}
      </div>
    </>
  );
  const optionsBlock = (
    <>
      <div>
        <p className={sectionTitleClass}>Options</p>
        <div className={cardClass}>
          <MenuRow
            label="Discipline"
            value={disciplineLabel}
            muted={!discipline}
            icon={<Dumbbell aria-hidden size={18} strokeWidth={1.8} className="text-muted" />}
            onOpen={() => setScreen("discipline")}
          />
          <MenuRow
            label="Alerte"
            value={alertValue(0)}
            muted={alerts.length === 0}
            icon={<Bell aria-hidden size={18} strokeWidth={1.8} className="text-muted" />}
            onOpen={() => setScreen("alert")}
          />
          {alerts.length > 0 ? (
            <MenuRow
              label="2e alerte"
              value={alertValue(1)}
              muted={alerts.length < 2}
              icon={<Bell aria-hidden size={18} strokeWidth={1.8} className="text-muted" />}
              onOpen={() => setScreen("alert2")}
            />
          ) : null}
        </div>
        <p className="px-4 pt-1.5 text-[12.5px] leading-[1.45] text-muted">{alertHint}</p>
      </div>
    </>
  );
  const paymentBlock = (
    <>
      <div>
        <p className={sectionTitleClass}>Paiement</p>
        <div className={cardClass}>
          <div className={rowClass} data-field="price">
            <span className="text-[16px] lg:text-[14px] text-text">{priceLabel}</span>
            <span className="flex items-center gap-1.5">
              {priceInput}
              <span className="text-[15px] text-muted">{currencySymbol(currency)}</span>
            </span>
          </div>
          <div className={rowClass}>
            <span className="text-[16px] lg:text-[14px] text-text">Paiement</span>
            {paymentSwitch}
          </div>
          <div className={rowClass}>
            <span className="text-[16px] lg:text-[14px] text-text">Appliquer la TVA</span>
            <Switch checked={vat.apply} onChange={vat.setApply} label="Appliquer la TVA" />
          </div>
          {vat.apply ? (
            <>
              <div className={rowClass}>
                <label htmlFor={`${formId}-vat`} className="text-[16px] lg:text-[14px] text-text">
                  Taux de TVA
                </label>
                {vatRateInput}
              </div>
              <div className={rowClass}>
                <span className="text-[16px] lg:text-[14px] text-text">
                  TVA comprise dans le prix
                </span>
                <Switch
                  checked={vat.included}
                  onChange={vat.setIncluded}
                  label="TVA comprise dans le prix"
                />
              </div>
            </>
          ) : null}
        </div>
        <p aria-live="polite" className="px-4 pt-1.5 text-[12.5px] leading-[1.45] text-muted">
          {priceHint}
        </p>
      </div>
    </>
  );
  const notesCard = (
    <>
      <div className={cardClass}>
        <textarea
          aria-label="Note du coach"
          placeholder="Note du coach (facultatif)"
          rows={2}
          maxLength={500}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="block w-full resize-none bg-transparent px-4 py-3 text-[16px] lg:text-[14px] leading-[1.45] text-text outline-none placeholder:text-faint"
        />
      </div>
    </>
  );

  const sheet = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2.5 px-4 pt-3 pb-3">
        <button
          type="button"
          onClick={onCancel}
          aria-label="Annuler"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-text inset-ring inset-ring-line transition-colors duration-150 hover:bg-dlg-tile"
        >
          <X aria-hidden size={20} strokeWidth={2} />
        </button>
        {kindSwitch}
        <button
          type="submit"
          form={formId}
          disabled={submitDisabled}
          aria-label={submitLabel}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-cta text-on-cta transition-[scale,opacity] duration-150 active:scale-95 disabled:opacity-50"
        >
          <Check aria-hidden size={20} strokeWidth={2.4} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-8 [&>*]:shrink-0">
        {errorBanner}
        {noticeLine}
        {titleCard}
        {whenBlock}
        {locationBlock}
        {athleteBlock}
        {optionsBlock}
        {paymentBlock}
        {notesCard}
      </div>
    </div>
  );

  // --- Ordinateur : la bulle du Mac --------------------------------------------------------------
  const label = (text: string) => (
    <span className="text-right text-[13.5px] text-muted">{text}</span>
  );
  const separator = <span aria-hidden className="col-span-2 my-1.5 h-px bg-line" />;
  const athleteItems: PopupItem[] = [
    ...athletes.map((athlete): PopupItem => ({
      kind: "option",
      value: athlete.id,
      label: athlete.name,
    })),
    { kind: "separator" },
    {
      kind: "option",
      value: NEW_ATHLETE,
      label: "Nouveau sportif",
      trailing: <Plus aria-hidden size={14} className="text-violet" />,
    },
  ];
  const alertItems = (index: 0 | 1): PopupItem[] => [
    { kind: "option", value: "", label: "Aucune" },
    { kind: "separator" },
    ...alertChoices(index).map((offset): PopupItem => ({
      kind: "option",
      value: String(offset),
      label: alertLabel(offset, allDay),
    })),
  ];
  const disciplineItems: PopupItem[] = [
    { kind: "option", value: "", label: "Non précisée" },
    { kind: "separator" },
    ...SESSION_DISCIPLINES.map((option): PopupItem => ({
      kind: "option",
      value: option,
      label: disciplineLabels[option],
    })),
  ];
  const bubbleMain = (
    <>
      {errorBanner}
      {noticeLine}
      <input
        ref={titleRef}
        aria-label="Titre"
        placeholder={fallbackTitle || "Nouvelle séance"}
        maxLength={120}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        className="w-full rounded-[6px] bg-transparent text-[22px] leading-tight font-semibold text-text outline-none placeholder:text-faint selection:bg-violet/40"
      />
      <label className="-mt-1 flex items-center gap-2 text-muted">
        <MapPin aria-hidden size={15} strokeWidth={1.8} className="shrink-0" />
        <input
          aria-label="Lieu"
          placeholder="Ajouter un lieu"
          maxLength={120}
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          className="h-7 min-w-0 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-muted"
        />
      </label>
      <div className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        {separator}
        {label("Type")}
        {kindSwitch}
        {label("Début")}
        <span className="flex flex-wrap items-center gap-1.5">
          <DateChip label="Date de début" value={startsOn} long onChange={changeStartsOn} />
          {allDay ? null : startTimeInput}
        </span>
        {label("Fin")}
        <span className="flex flex-wrap items-center gap-1.5">
          <span className={`${chipClass} text-text-2`}>{formatDay(startsOn, true)}</span>
          {allDay ? null : endTimeInput}
          {timeProblem || allDay ? null : (
            <span className="text-[13px] text-muted">{formatDuration(duration)}</span>
          )}
        </span>
        <span />
        <span className="flex">
          <MacCheck checked={allDay} onChange={toggleAllDay} label="Jour entier" />
        </span>
        {timeNote ? (
          <>
            <span />
            {timeNote}
          </>
        ) : null}
        {label("Récurrence")}
        <span className="flex">
          <PopupSelect
            label="Récurrence"
            valueLabel={presetLabels[preset]}
            items={recurrenceItems}
            selected={preset}
            onSelect={chooseRecurrence}
          />
        </span>
        {rule ? (
          <>
            {label("Fin de la répétition")}
            <span className="flex flex-wrap items-center gap-1.5">
              <PopupSelect
                label="Fin de la répétition"
                valueLabel={endsOn ? "À une date" : "Jamais"}
                items={[
                  { kind: "option", value: "never", label: "Jamais" },
                  { kind: "option", value: "date", label: "À une date" },
                ]}
                selected={endsOn ? "date" : "never"}
                onSelect={(value) => setEndsOn(value === "never" ? "" : endsOn || startsOn)}
              />
              {endsOn ? (
                <DateChip
                  label="Date de fin de la répétition"
                  value={endsOn}
                  min={startsOn}
                  long
                  onChange={setEndsOn}
                />
              ) : null}
            </span>
            <span />
            <p className="text-[12.5px] leading-[1.45] text-muted">{sentence}</p>
          </>
        ) : null}
        {separator}
        {kind === "individual" ? (
          <>
            {label("Sportif")}
            {newClient ? (
              <input
                aria-label="Nom du nouveau sportif"
                placeholder="Nom du nouveau sportif"
                value={newAthleteName}
                maxLength={161}
                autoComplete="off"
                autoFocus
                onChange={(event) => setNewAthleteName(event.target.value)}
                className={`${chipClass} w-full font-normal placeholder:text-faint`}
              />
            ) : (
              <span className="flex min-w-0">
                <PopupSelect
                  label="Sportif"
                  valueLabel={athleteName ?? "Choisir un sportif"}
                  muted={!athleteName}
                  items={athleteItems}
                  selected={athleteId || null}
                  onSelect={chooseAthlete}
                  search={athletes.length > 8}
                />
              </span>
            )}
            {newClient ? (
              <>
                <span />
                <p className="text-[12.5px] leading-[1.45] text-muted">
                  Sa fiche est créée avec son nom, à compléter.{" "}
                  <button
                    type="button"
                    onClick={() => setNewClient(false)}
                    className="font-semibold text-violet-text"
                  >
                    Choisir dans la liste
                  </button>
                </p>
              </>
            ) : null}
          </>
        ) : (
          <>
            <span className="self-start pt-1.5 text-right text-[13.5px] text-muted">
              Sportifs inscrits
            </span>
            <span
              role="group"
              aria-label={`Sportifs inscrits : ${enrolledLabel}`}
              className="flex max-h-[148px] flex-wrap gap-1.5 overflow-y-auto"
            >
              {athletes.map((athlete) => {
                const on = athleteIds.includes(athlete.id);
                return (
                  <button
                    key={athlete.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleEnrolled(athlete.id)}
                    className={`inline-flex h-7 items-center gap-1 rounded-[7px] px-2 text-[12.5px] transition-colors duration-150 ${
                      on ? "bg-violet text-white" : "bg-dlg-tile text-text hover:bg-dlg-tile-hover"
                    }`}
                  >
                    {on ? <Check aria-hidden size={12} strokeWidth={2.6} /> : null}
                    {athlete.name}
                  </button>
                );
              })}
              {athletes.length === 0 ? (
                <span className="text-[13px] text-muted">Aucun sportif actif.</span>
              ) : null}
            </span>
          </>
        )}
        {label("Discipline")}
        <span className="flex">
          <PopupSelect
            label="Discipline"
            valueLabel={disciplineLabel}
            muted={!discipline}
            items={disciplineItems}
            selected={discipline}
            onSelect={setDiscipline}
          />
        </span>
        {label("Alerte")}
        <span className="flex">
          <PopupSelect
            label="Alerte"
            valueLabel={alertValue(0)}
            muted={alerts.length === 0}
            items={alertItems(0)}
            selected={alerts[0] === undefined ? "" : String(alerts[0])}
            onSelect={(value) => chooseAlert(0, value)}
          />
        </span>
        {alerts.length > 0 ? (
          <>
            {label("2e alerte")}
            <span className="flex">
              <PopupSelect
                label="2e alerte"
                valueLabel={alertValue(1)}
                muted={alerts.length < 2}
                items={alertItems(1)}
                selected={alerts[1] === undefined ? "" : String(alerts[1])}
                onSelect={(value) => chooseAlert(1, value)}
              />
            </span>
            <span />
            <p className="text-[12.5px] leading-[1.45] text-muted">{alertHint}</p>
          </>
        ) : null}
        {separator}
        {label("Prix")}
        <span className="flex flex-wrap items-center gap-1.5">
          {priceInput}
          <span className="text-[13.5px] text-muted">{currencySymbol(currency)}</span>
          {paymentSwitch}
        </span>
        {label("TVA")}
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <MacCheck checked={vat.apply} onChange={vat.setApply} label="Appliquer la TVA" />
          {vat.apply ? (
            <>
              {vatRateInput}
              <MacCheck
                checked={vat.included}
                onChange={vat.setIncluded}
                label="TVA comprise dans le prix"
              />
            </>
          ) : null}
        </span>
        <span />
        <p aria-live="polite" className="text-[12.5px] leading-[1.45] text-muted">
          {priceHint}
        </p>
        {separator}
      </div>
      <textarea
        aria-label="Note du coach"
        placeholder="Note du coach (facultatif)"
        rows={2}
        maxLength={500}
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        className="block w-full resize-none bg-transparent text-[14px] leading-[1.45] text-text outline-none placeholder:text-muted"
      />
    </>
  );
  const bubble = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 pt-5 pb-4 [&>*]:shrink-0">
        {screen === "custom" && rule ? (
          <CustomRule
            rule={rule}
            startsOn={startsOn}
            onChange={setRule}
            onBack={back}
            layout="popover"
          />
        ) : (
          bubbleMain
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
        {/* Modification dans la fenêtre d'une séance : un vrai bouton pour revenir à la fiche. */}
        {locked ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-9 items-center rounded-[10px] px-3 text-[14px] font-medium text-text-2 transition-colors duration-150 hover:bg-surface-2"
          >
            Annuler
          </button>
        ) : (
          <span className="text-[12.5px] text-muted">Échap pour annuler</span>
        )}
        <button
          type="submit"
          form={formId}
          disabled={submitDisabled}
          className="inline-flex h-9 items-center rounded-[10px] bg-cta px-4 text-[14px] font-semibold text-on-cta transition-[scale,opacity] duration-150 active:scale-[0.97] disabled:opacity-50"
        >
          {pending ? "Enregistrement…" : locked ? submitLabel : "Ajouter"}
        </button>
      </div>
    </div>
  );

  // --- Page « Modifier la séance » (D-206) : les cartes de la feuille, sur deux colonnes sur
  // ordinateur, sous le récapitulatif en direct (kit C-RECAP, D-123) ; téléphone : la carte « qui »,
  // les cartes, la barre fixe Annuler / Enregistrer. Le type et le sportif d'une séance individuelle ne
  // changent pas (supprimer puis recréer).
  if (layout === "page") {
    const individual = athletes.find((athlete) => athlete.id === v.athleteId) ?? null;
    const enrolledAthletes = athletes.filter((athlete) => athleteIds.includes(athlete.id));
    const whoLabel = enrolledAthletes.length === 0 ? "Aucun inscrit" : enrolledLabel;
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(startsOn)
      ? new Date(`${startsOn}T12:00:00Z`)
      : null;
    const at = allDay ? "toute la journée" : startTime || "—";
    const day = startDate ? RECAP_DAY.format(startDate) : "";
    const when = !startDate
      ? "—"
      : !rule
        ? `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${at}`
        : preset === "weekly"
          ? `Chaque ${RECAP_WEEKDAY.format(startDate)}, ${at}`
          : `${preset === "custom" ? describeRule(rule, startsOn, null) : presetLabels[preset]}, ${at}`;
    const recap = [
      { label: "Quand", value: when },
      { label: "Durée", value: allDay ? "Journée" : `${duration} min` },
      {
        label: "Jusqu'au",
        value: rule ? (endsOn ? formatDay(endsOn) : "Sans fin") : "—",
      },
      {
        label: "Prix",
        value: paidCents === null ? "—" : `${format(paidCents)}${withVat ? " TTC" : ""}`,
      },
      { label: "Paiement", value: paymentMethod === "cash" ? "Espèces" : "Virement" },
    ];
    const submitButton = (className: string) => (
      <button type="submit" form={formId} disabled={submitDisabled} className={className}>
        {pending ? "Enregistrement…" : submitLabel}
      </button>
    );
    return (
      <div className="flex w-full flex-col gap-3 lg:max-w-[1120px] lg:gap-4">
        {/* Récapitulatif en direct (ordinateur). */}
        <aside
          aria-label="Récapitulatif de la séance"
          className="grid grid-cols-[minmax(0,1fr)_170px] items-center gap-x-7 gap-y-3 rounded-[20px] bg-surface px-[22px] py-[18px] inset-ring inset-ring-line-soft max-lg:hidden xl:grid-cols-[220px_minmax(0,1fr)_170px]"
        >
          <p className="col-span-full text-[11.5px] leading-[normal] font-semibold tracking-[0.06em] text-faint uppercase">
            {kind === "group" ? "Séance collective" : "Séance individuelle"}
          </p>
          {kind === "group" ? (
            <div className="flex min-w-0 flex-col gap-2.5">
              {enrolledAthletes.length > 0 ? (
                <span className="flex">
                  {enrolledAthletes.slice(0, 6).map((athlete) => (
                    <span
                      key={athlete.id}
                      className="-ml-2 flex rounded-full ring-2 ring-surface first:ml-0"
                    >
                      <Avatar name={athlete.name} size="stack" photoPath={athlete.photoPath} />
                    </span>
                  ))}
                </span>
              ) : null}
              <span className="text-[14.5px] leading-[normal] font-semibold">{whoLabel}</span>
            </div>
          ) : individual ? (
            <div className="flex min-w-0 items-center gap-3">
              <Avatar
                name={individual.name}
                size="who"
                photoPath={individual.photoPath}
                sex={individual.sex}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[14.5px] leading-[normal] font-semibold">
                  {individual.name}
                </span>
                <Link
                  href={`${athletesPath}/${individual.id}`}
                  className="self-start rounded-[4px] text-[12.5px] leading-[normal] font-medium text-violet-text underline-offset-4 hover:underline"
                >
                  Voir la fiche
                </Link>
              </span>
            </div>
          ) : (
            <span className="text-[14.5px] font-semibold">Séance individuelle</span>
          )}
          <dl className="col-span-full grid min-w-0 grid-cols-5 gap-3 border-t border-line pt-3 max-xl:order-last xl:col-span-1 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-6">
            {recap.map((item) => (
              <div
                key={item.label}
                className="flex min-w-0 flex-col gap-[3px] text-[13px] leading-[normal]"
              >
                <dt className="text-muted">{item.label}</dt>
                <dd className="font-semibold text-pretty">{item.value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2">
            {submitButton(
              "inline-flex h-[42px] items-center justify-center rounded-[11px] bg-cta px-2 text-[14px] leading-[normal] font-semibold whitespace-nowrap text-on-cta transition-[background-color,scale] duration-150 hover:bg-cta-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
            )}
            <Link
              href={cancelHref}
              className="inline-flex h-[42px] items-center justify-center rounded-[11px] text-[14px] leading-[normal] font-medium text-text inset-ring inset-ring-line-2 transition-[background-color,scale] duration-150 hover:bg-surface-2 active:scale-[0.98]"
            >
              Annuler
            </Link>
          </div>
        </aside>

        {/* Téléphone : qui (le sportif, ou la séance collective et ses inscrits). */}
        <div className="flex items-center gap-3 rounded-[22px] bg-surface px-4 py-3.5 lg:hidden">
          {kind === "group" ? (
            <span
              aria-hidden
              className="grid size-[42px] shrink-0 place-items-center rounded-[13px] bg-status-accent-soft text-violet-text"
            >
              <Users size={18} strokeWidth={1.8} />
            </span>
          ) : individual ? (
            <Avatar
              name={individual.name}
              size="who"
              photoPath={individual.photoPath}
              sex={individual.sex}
            />
          ) : null}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[15px] leading-[normal] font-semibold">
              {kind === "group" ? "Séance collective" : (individual?.name ?? "Séance individuelle")}
            </span>
            <span className="text-[12.5px] leading-[normal] text-muted">
              {kind === "group" ? whoLabel : "Séance individuelle"}
            </span>
          </span>
        </div>

        <form id={formId} action={formAction} noValidate className="flex flex-col gap-3">
          {screen === "main" ? (
            <>
              {errorBanner}
              <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
                <div className="flex min-w-0 flex-col gap-3 [&>*]:shrink-0">
                  {titleCard}
                  {whenBlock}
                  {locationBlock}
                </div>
                <div className="flex min-w-0 flex-col gap-3 [&>*]:shrink-0">
                  {kind === "group" ? athleteBlock : null}
                  {optionsBlock}
                  {paymentBlock}
                  {notesCard}
                </div>
              </div>
            </>
          ) : (
            <div className="-mx-4 flex flex-col pb-4 lg:mx-auto lg:w-full lg:max-w-[560px] [&>*]:shrink-0">
              {subScreens[screen]}
            </div>
          )}
          {hidden}
        </form>

        {/* Bas de page : l'avertissement, et « Supprimer la séance » sur ordinateur. */}
        <div className="flex items-start justify-between gap-4 px-2 pt-1 lg:rounded-[20px] lg:bg-surface lg:px-[22px] lg:py-4 lg:inset-ring lg:inset-ring-line-soft">
          <p className="text-[12.5px] leading-[1.5] text-faint lg:text-muted">
            Pour changer de type ou de sportif, supprime la séance et crée-en une nouvelle.
          </p>
          {footer ? <div className="shrink-0 max-lg:hidden">{footer}</div> : null}
        </div>

        <MobileActionBar>
          <Link href={cancelHref} className={mobileActionSecondaryClass}>
            Annuler
          </Link>
          {submitButton(mobileActionPrimaryClass)}
        </MobileActionBar>
      </div>
    );
  }

  return (
    <form
      id={formId}
      action={formAction}
      noValidate
      className={`flex min-h-0 flex-1 flex-col ${popover ? "bg-dlg" : "bg-bg"}`}
    >
      {popover ? (
        bubble
      ) : screen === "main" ? (
        sheet
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-6 [&>*]:shrink-0">
          {subScreens[screen]}
        </div>
      )}
      {hidden}
    </form>
  );
}
