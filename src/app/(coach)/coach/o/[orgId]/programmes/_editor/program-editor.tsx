"use client";

import { sessionDiscipline } from "@/domain/training/blocks/session";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CalendarDays,
  Copy,
  Eye,
  FileDown,
  FileText,
  Flag,
  History,
  LayoutTemplate,
  Lock,
  Pencil,
  Plus,
  Printer,
  Shapes,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { BackGuardProvider, BackLink, markReplace } from "@/components/layout/back-link";
import { MobileBarTitle, MobileBarTool } from "@/components/layout/mobile-bar";
import { ProgramPdfButton } from "@/components/programs/program-pdf-button";
import { SessionDetail } from "@/components/programs/session-detail";
import { Avatar } from "@/components/ui/avatar";
import { MoreMenu, type MoreMenuItem } from "@/components/ui/more-menu";
import { ConfirmDialog, DialogBody, Overlay } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import type { AthleteValues } from "@/domain/training/blocks/hints";
import type { LearnedWord } from "@/domain/training/blocks/parse";
import {
  chosenDiscipline,
  disciplineLabels,
  disciplineStyles,
  type Discipline,
} from "@/domain/training/discipline";
import { settleDiscipline } from "@/domain/training/program-discipline";
import { applyEvolution } from "@/domain/training/blocks/evolve";
import {
  addSessionOnDay,
  addWeekCopy,
  copyToFollowingWeeks,
  duplicateSession,
  duplicateWeekAfter,
  emptySession,
  findSession,
  MAX_WEEKS,
  moveSessionTo,
  programSport,
  removeSession,
  removeWeek,
  renameWeek,
  restoreSession,
  type RestoreOutcome,
  setWeekLight,
  weekIsFull,
} from "@/domain/training/plan-edit";
import {
  phaseOfWeek,
  weekName,
  type ProgramDraft,
  type ProgramPlan,
  type Week,
} from "@/domain/training/program-plan";
import { validateForPublish, type PublishContext } from "@/domain/training/program-publication";
import { pdfBook } from "@/domain/training/pdf/book";
import { allFiches } from "@/domain/training/pdf/book-fiches";
import {
  emptyAimContext,
  fichePage,
  previewBookInput,
  previewDraft,
} from "@/domain/training/pdf/book-input";
import {
  addMineFiche,
  EMPTY_FICHES,
  removeMineFiche,
  toggleFiche,
  updateMineFiche,
  type FicheSettings,
  type MineFiche,
} from "@/domain/training/pdf/fiche-settings";
import { localId } from "@/domain/training/local-id";
import {
  applySessionDay,
  applyWeekSchedule,
  dayApplicationReach,
  dayHasRoom,
  isPastWeek,
  orderedSessions,
  sessionDay,
  sessionsOnDay,
  setWeekFixed,
  setWeekOrdered,
  type ScheduleScope,
} from "@/domain/training/scheduling";
import { programLastDay } from "@/domain/training/program-status";
import {
  MAX_SESSIONS_PER_DAY,
  MAX_SESSIONS_PER_WEEK,
  WEEKDAYS,
  type SessionBody,
  type SessionDraft,
  type Weekday,
} from "@/domain/training/session-v2";
import {
  archiveProgram,
  archiveTemplate,
  duplicateProgram,
  duplicateTemplate,
  publishProgram,
  readSavedFiches,
  saveFiche,
  saveProgramAsTemplate,
  saveSessionAsTemplate,
  setProgramAthlete,
  setProgramNewAthlete,
  unarchiveProgram,
} from "@/features/programs/actions";
import { quickAthleteName } from "@/features/athletes/quick-name";
import type { AthleteChoice } from "@/features/programs/athlete-choices";
import type { LibraryChoice } from "@/features/programs/library-choices";
import type { SavedFiche } from "@/features/programs/saved-fiches-schema";

import {
  copiedMessage,
  EvolveSheet,
  PlaceMenu,
  SessionMenu,
  WeekMenu,
} from "../_blocs/agenda-menus";
import { BlocksSessionEditor, type BlocksSessionMeta } from "../_blocs/blocks-session-editor";
import { ProgramAgenda, revealWeek, useDesktop } from "../_blocs/program-agenda";
import { rememberEditorDepth, useSafeLeave } from "../_session/safe-leave";

import { AthleteField, AthleteSheet, type AthletePick } from "./athlete-sheet";
import { saveStatusLabel, useEditor } from "./editor-provider";
import { DayPicker, ProposeDaysDialog, type DayChoice, type DaysContext } from "./fixed-days";
import {
  DatesSheet,
  DisciplineSheet,
  GoalSheet,
  PublishSheet,
  TextSheet,
  type SessionTemplateOption,
} from "./editor-sheets";
import { FicheSheet, FichesSheet } from "./fiches-sheets";
import { PdfPreview, type PreviewFormat } from "./pdf-preview";

// Éditeur de programme (maquette « Programme en blocs » v18, tranche 4). En haut, la carte du
// programme (ordinateur) ou son en-tête (téléphone) ; dessous, l'agenda des semaines : chaque semaine
// et ses séances en cases complètes (durée, distance, toute la séance). Toucher une case ouvre la
// séance ; « × » la supprime avec « Annuler » ; « + Séance » ajoute une séance vide du sport du
// programme ; « + Semaine » copie la dernière. Les phases sont devenues des noms de semaine (option A).
// Un modèle s'ouvre ici aussi, sans sportif ni dates ; un modèle Coory en lecture seule.

const isPhone = () => !window.matchMedia("(min-width: 1024px)").matches;

export type EditorMeta = {
  base: string;
  mode: "program" | "template";
  athlete: { name: string; firstName: string; photoPath: string | null } | null;
  athleteId: string | null;
  // « Pour qui ? » (tranche 5) : les sportifs de l'organisation, tant que le programme n'a jamais été
  // publié (null ensuite : le sportif est fixé, et dans un modèle).
  athletes: AthleteChoice[] | null;
  // Programme : la version publiée active, s'il y en a une.
  // sourceRevision : la révision du brouillon qui a donné cette version (« Modifications non publiées »
  // dès que le brouillon enregistré en diffère).
  publication: { number: number; sourceRevision: number | null } | null;
  athleteHref: string | null;
  today: string;
  templateSource: "coory" | "mine" | null;
  // Semaine (et séance) à ouvrir : retour de l'éditeur de séance.
  focus: { week: number | null; session: string | null };
  sessionTemplates: (SessionTemplateOption & { body: SessionBody; version: number })[];
  // La séance ouverte dans l'agenda (ordinateur) : repères du sportif (null dans un modèle),
  // bibliothèque et mots appris, comme sur la page d'une séance.
  sessionEditor: {
    athlete: AthleteValues | null;
    library: LibraryChoice[];
    learned: LearnedWord[];
  };
  // Venu de la fiche du sportif (?retour=, revue MVP du 13/11, B15) : le retour du téléphone y ramène.
  returnTo: { href: string; label: string } | null;
  publishContext:
    | (Omit<PublishContext, "maxByExercise" | "coachSessionIds"> & {
        maxByExercise: [
          string,
          { kg: number; estimated: boolean; fromKg: number; fromReps: number },
        ][];
        coachSessionIds: string[];
      })
    | null;
};
const dayMonth = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayOnly = new Intl.DateTimeFormat("fr-BE", { day: "numeric", timeZone: "UTC" });
const weekdayShort = new Intl.DateTimeFormat("fr-BE", { weekday: "short", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("fr-BE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

function coachLabel(session: SessionDraft): string | undefined {
  if (!session.withCoach) return undefined;
  const date = asDate(session.withCoach.date);
  const day = weekdayShort.format(date).replace(".", "");
  const label = `${day.charAt(0).toUpperCase()}${day.slice(1)} ${dayOnly.format(date)}`;
  return `Avec le coach · ${label}${session.withCoach.time ? ` · ${session.withCoach.time}` : ""}`;
}

const PUBLISH_EVENT = "coory:publier";
// L'en-tête (ordinateur) ouvre « Pour qui ? » et « Enregistrer comme modèle » par des événements.
const ATHLETE_EVENT = "coory:pour-qui";
const SAVE_TEMPLATE_EVENT = "coory:enregistrer-modele";

// « Aperçu du PDF » (tranche 6) : l'en-tête (ordinateur) ouvre la fenêtre de l'éditeur.
const PREVIEW_EVENT = "coory:apercu-pdf";

const isDraft = (plan: ProgramPlan | ProgramDraft): plan is ProgramDraft => "startDate" in plan;

type SerializedContext = NonNullable<EditorMeta["publishContext"]>;
const toPublishContext = (context: SerializedContext): PublishContext => ({
  ...context,
  maxByExercise: new Map(context.maxByExercise),
  coachSessionIds: new Set(context.coachSessionIds),
});

// Le livre que l'éditeur calcule pour la feuille « Fiches du PDF » (ses lignes, le compteur, la page
// d'une fiche ajoutée) : avec les repères du sportif s'il y en a un, sinon la règle seule.
function editorBook(
  plan: ProgramPlan | ProgramDraft,
  context: SerializedContext | null,
  athleteName: string | null,
) {
  return previewBookInput(
    plan,
    context
      ? toPublishContext(context)
      : emptyAimContext(isDraft(plan) ? plan : previewDraft(plan)),
    athleteName,
  );
}

// « + Séance » d'une semaine en jours fixes, sans jour choisi (vue liste) : le premier jour libre,
// sinon le premier qui a encore de la place.
function firstFreeDay(week: Week): Weekday | null {
  return (
    WEEKDAYS.find((day) => sessionsOnDay(week, day).length === 0) ??
    WEEKDAYS.find((day) => dayHasRoom(week, day)) ??
    null
  );
}

const pill =
  // Étiquette : un rectangle aux coins arrondis, jamais une capsule (16/11/2026).
  "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] leading-[normal] font-semibold whitespace-nowrap";
const smallButton =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-surface px-3 text-[12.5px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 enabled:hover:bg-surface-2 enabled:active:scale-[0.97] disabled:text-faint";
const card = "rounded-[20px] bg-surface";
const phoneButtonBase =
  "inline-flex h-11 items-center justify-center rounded-[12px] text-[14px] font-semibold whitespace-nowrap transition-[scale] duration-150 active:scale-[0.98]";
const phoneButton = `${phoneButtonBase} flex-1 px-4`;
// À côté de « Dupliquer dans Mes modèles » (modèle Coory) : « Utiliser » prend la largeur de son mot,
// pour que le libellé long tienne sur une ligne à 390 px (recette du 19/11).
const phoneButtonFit = `${phoneButtonBase} shrink-0 px-5`;

export function ProgramEditor({ meta }: { meta: EditorMeta }) {
  const editor = useEditor<ProgramDraft | ProgramPlan>();
  const { plan, update, readOnly, organizationId, target } = editor;
  const router = useRouter();
  const toast = useToast();
  const { leave, dialog: leaveDialog } = useSafeLeave();
  const backHref =
    meta.returnTo?.href ??
    (target.kind === "program" ? meta.base : `${meta.base}?onglet=modeles-programme`);
  const backLabel =
    meta.returnTo?.label ?? (target.kind === "program" ? "Programmes" : "Modèles de programme");
  const draft = isDraft(plan) ? plan : null;
  // La semaine d'accueil : celle en cours d'un programme, sinon la première.
  const startDate = draft?.startDate ?? null;
  const homeWeek = useMemo(() => {
    if (startDate) {
      const days = Math.floor((Date.parse(meta.today) - Date.parse(startDate)) / 86_400_000);
      return Math.min(Math.max(Math.floor(days / 7) + 1, 1), plan.weeks.length);
    }
    return 1;
  }, [startDate, meta.today, plan.weeks.length]);
  // La semaine dont on ouvre une fenêtre (son « ⋯ », le « ⋯ » d'une de ses séances).
  const [weekIndex, setWeekIndex] = useState(() =>
    meta.focus.week && plan.weeks.some((item) => item.index === meta.focus.week)
      ? meta.focus.week
      : homeWeek,
  );
  const week = plan.weeks.find((item) => item.index === weekIndex) ?? plan.weeks[0];
  const ordered = useMemo(() => (week ? orderedSessions(week) : []), [week]);
  // La séance mise en avant : celle d'où l'on revient, puis celle dont on ouvre le « ⋯ ».
  const [sessionKey, setSessionKey] = useState<string | null>(meta.focus.session);
  const session = ordered.find((item) => item.key === sessionKey) ?? null;
  // Ordinateur : la séance ouverte dans l'agenda (?seance=, gardée au rechargement). Supprimée, elle se
  // ferme ; « Annuler » la rouvre. En lecture seule, une séance se lit dans une fenêtre.
  const desktop = useDesktop() && !readOnly;
  const [openKey, setOpenKey] = useState<string | null>(meta.focus.session);
  const opened = desktop && openKey ? findSession(plan, openKey) : null;

  const [sheet, setSheet] = useState<
    | null
    | "session-menu"
    | "place"
    | "save-session-template"
    | "evolve"
    | "rename-week"
    | "rename"
    | "discipline"
    | "dates"
    | "goal"
    | "save-template"
    | "archive"
    | "publish"
    | "athlete"
    | "publish-athlete"
    | "remove-week"
    | "ordered"
  >(null);
  const [pending, startTransition] = useTransition();
  // Jours fixes (03b) : le jour d'une séance (fenêtre), et la proposition en passant une semaine en
  // « Jours fixes ».
  const [dayPicker, setDayPicker] = useState<string | null>(null);
  // Modèle en lecture seule (Coory) : une case touchée ouvre la séance à lire, dans une fenêtre.
  const [reading, setReading] = useState<{ key: string; week: number } | null>(null);
  const [proposal, setProposal] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [athleteError, setAthleteError] = useState<string | null>(null);
  const [openedRevision] = useState(editor.revision);
  // « Aperçu du PDF » et ses fiches (tranche 6) : la fenêtre, puis « Fiches du PDF », puis une fiche
  // (nouvelle : null). Le format choisi reste le temps de la page.
  const [pdfView, setPdfView] = useState<null | "preview" | "fiches" | { fiche: string | null }>(
    null,
  );
  const [previewFormat, setPreviewFormat] = useState<PreviewFormat>("phone");
  const [savedFiches, setSavedFiches] = useState<SavedFiche[]>([]);
  // Publié et rien n'a changé depuis : « Publier » le dit au lieu d'annoncer une version de plus.
  const unpublished =
    meta.publication !== null &&
    editor.revision > 0 &&
    editor.revision !== meta.publication.sourceRevision;
  const nothingToPublish = meta.publication !== null && !unpublished;
  const athleteFirstName = meta.athlete?.firstName ?? "Le sportif";
  const publishedNumber = meta.publication?.number ?? 0;
  // « Publier » sans sportif : « Publier pour qui ? » d'abord (tranche 5).
  const withoutAthlete = meta.mode === "program" && meta.athlete === null;
  useEffect(() => {
    const open = () => {
      if (nothingToPublish)
        return toast(`Rien à publier : la version ${publishedNumber} est déjà à jour.`);
      setPublishError(null);
      setAthleteError(null);
      setSheet(withoutAthlete ? "publish-athlete" : "publish");
    };
    const chooseAthlete = () => {
      setAthleteError(null);
      setSheet("athlete");
    };
    const saveTemplate = () => setSheet("save-template");
    window.addEventListener(PUBLISH_EVENT, open);
    window.addEventListener(ATHLETE_EVENT, chooseAthlete);
    window.addEventListener(SAVE_TEMPLATE_EVENT, saveTemplate);
    return () => {
      window.removeEventListener(PUBLISH_EVENT, open);
      window.removeEventListener(ATHLETE_EVENT, chooseAthlete);
      window.removeEventListener(SAVE_TEMPLATE_EVENT, saveTemplate);
    };
  }, [nothingToPublish, publishedNumber, toast, withoutAthlete]);

  // L'aperçu lit le brouillon enregistré : ce qui attend part d'abord.
  const { flush } = editor;
  const openPreview = useCallback(() => {
    void flush().finally(() => setPdfView("preview"));
  }, [flush]);
  useEffect(() => {
    window.addEventListener(PREVIEW_EVENT, openPreview);
    return () => window.removeEventListener(PREVIEW_EVENT, openPreview);
  }, [openPreview]);

  const currentWeek = draft
    ? Math.floor((Date.parse(meta.today) - Date.parse(draft.startDate)) / (7 * 86_400_000)) + 1
    : null;
  const locked = (index: number) =>
    draft ? isPastWeek(draft.startDate, index, meta.today) : false;
  const editHref = (key: string) =>
    readOnly
      ? null
      : target.kind === "program"
        ? `${meta.base}/${target.programId}/seances/${key}${
            meta.returnTo ? `?editeur=${encodeURIComponent(meta.returnTo.href)}` : ""
          }`
        : `${meta.base}/modeles/${target.templateId}/seances/${key}`;

  // Ouvrir une séance seulement quand le brouillon est bien enregistré : sinon sa page ne la
  // trouverait pas (« Page introuvable »).
  const openSession = async (key: string) => {
    const href = editHref(key);
    if (!href) return;
    if (!(await editor.flush())) {
      toast("Le brouillon n'est pas enregistré : recharge la page, puis réessaie.");
      return;
    }
    // Téléphone : le retour de la séance revient à l'agenda, une seule étape (safe-leave).
    if (isPhone()) rememberEditorDepth(0);
    router.push(href);
  };

  // L'adresse garde la séance ouverte (et sa semaine) : rechargée, la page la rouvre.
  const keepInAddress = (key: string | null, index: number | null) => {
    const url = new URL(window.location.href);
    if (key) url.searchParams.set("seance", key);
    else url.searchParams.delete("seance");
    if (key && index) url.searchParams.set("semaine", String(index));
    else url.searchParams.delete("semaine");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };
  // `index` : la semaine d'une séance qui vient d'être créée (pas encore dans `plan`).
  const openOnDesk = (key: string, index = findSession(plan, key)?.week.index ?? null) => {
    setOpenKey(key);
    keepInAddress(key, index);
  };
  const closeOnDesk = () => {
    setOpenKey(null);
    keepInAddress(null, null);
  };
  const sessionMeta: BlocksSessionMeta | null = opened
    ? {
        base: target.kind === "program" ? meta.base : `${meta.base}/modeles`,
        programId: target.kind === "program" ? target.programId : target.templateId,
        sessionKey: opened.session.key,
        weekIndex: opened.week.index,
        athlete: meta.sessionEditor.athlete,
        library: meta.sessionEditor.library,
        learned: meta.sessionEditor.learned,
        templates: meta.sessionTemplates,
        returnTo: null,
        editorReturn: meta.returnTo?.href ?? null,
      }
    : null;

  // Une semaine a 14 séances au plus (D-164), un jour 4 (jours fixes).
  const full = week ? weekIsFull(plan, week.index) : false;
  const tooMany = () => toast(`${MAX_SESSIONS_PER_WEEK} séances au plus par semaine.`);
  // « + Séance » : une séance vide, à écrire en la touchant (« Séance vide · Touche pour écrire »).
  const addOnDay = (index: number, day: Weekday | null) => {
    const target = plan.weeks.find((item) => item.index === index);
    if (!target) return;
    if (weekIsFull(plan, index)) return tooMany();
    const chosen = target.scheduling === "fixed" ? (day ?? firstFreeDay(target)) : null;
    if (target.scheduling === "fixed" && (!chosen || !dayHasRoom(target, chosen)))
      return toast(`${MAX_SESSIONS_PER_DAY} séances au plus par jour.`);
    let created: string | null = null;
    update((current) => {
      const result = addSessionOnDay(
        current,
        index,
        emptySession(programSport(current.discipline)),
        chosen,
      );
      created = result.key;
      return result.plan;
    });
    // Ordinateur : la séance vide s'ouvre dans l'agenda, prête à écrire (maquette newIn).
    if (created && desktop) openOnDesk(created, index);
    else if (created) setSessionKey(created);
  };
  // « × » : la séance sort tout de suite, « Annuler » la remet à sa place.
  const removeWithUndo = (key: string, index: number) => {
    const target = plan.weeks.find((item) => item.index === index);
    const position = target ? target.sessions.findIndex((item) => item.key === key) : -1;
    const removed = target?.sessions[position];
    if (!removed) return;
    update((current) => removeSession(current, index, key));
    toast("Séance supprimée.", {
      action: {
        label: "Annuler",
        onClick: () => {
          // La place a pu être prise entre-temps (relecture de la tranche 4) : on le dit.
          const done = { outcome: "restored" as RestoreOutcome };
          update((current) => {
            const result = restoreSession(current, index, removed, position);
            done.outcome = result.outcome;
            return result.plan;
          });
          if (done.outcome === "full") {
            toast("La semaine est pleine : la séance n'a pas pu revenir.");
          } else if (done.outcome === "dayless") {
            toast("Ce jour est plein : la séance revient sans jour.");
          }
        },
      },
    });
  };

  // Publier (08) : vérifications côté navigateur, puis l'action (qui revérifie tout).
  const publishContext: PublishContext | null = meta.publishContext
    ? toPublishContext(meta.publishContext)
    : null;
  const issues = draft && publishContext ? validateForPublish(draft, publishContext) : [];
  const nextVersion = (meta.publication?.number ?? 0) + 1;
  const sessionCount = plan.weeks.reduce((total, item) => total + item.sessions.length, 0);

  // Q1 du 10/12 : « Annuler » dans « Publier » ne change rien. La date d'avant le premier changement
  // dans la fenêtre, remise à la fermeture sans publication (null : rien à remettre).
  const startBeforePublish = useRef<string | null>(null);
  const closePublish = () => {
    const before = startBeforePublish.current;
    startBeforePublish.current = null;
    if (before)
      update((current) => (isDraft(current) ? { ...current, startDate: before } : current));
    setSheet(null);
  };

  const publish = () => {
    if (target.kind !== "program") return;
    setPublishError(null);
    startTransition(async () => {
      const saved = await editor.flush();
      if (!saved) return setPublishError("Le brouillon n'est pas enregistré. Réessaie.");
      const result = await publishProgram(
        organizationId,
        target.programId,
        editor.currentRevision(),
      );
      if (!result.ok && result.code === "NO_ATHLETE") {
        setAthleteError(null);
        return setSheet("publish-athlete");
      }
      if (!result.ok) return setPublishError(result.issues?.[0] ?? result.message);
      startBeforePublish.current = null;
      setSheet(null);
      toast(`Programme publié (version ${result.number}).`, {
        action: meta.athleteHref
          ? { label: "Voir", onClick: () => router.push(meta.athleteHref as string) }
          : undefined,
      });
      router.refresh();
    });
  };

  // « Pour qui ? » / « Publier pour qui ? » : le sportif se pose sur le brouillon, la page se relit
  // (ses repères deviennent ceux du sportif) ; depuis « Publier », la confirmation suit.
  const pickAthlete = (pick: AthletePick, then: "publish" | null) => {
    if (target.kind !== "program") return;
    setAthleteError(null);
    startTransition(async () => {
      // Le serveur relit les dates du brouillon : ce qui attend d'être enregistré part d'abord.
      await editor.flush();
      let firstName: string | null = null;
      let movedTo: string | null = null;
      if (pick.kind === "new") {
        const named = quickAthleteName(pick.name);
        const result = await setProgramNewAthlete(organizationId, target.programId, pick.name);
        if (!result.ok) return setAthleteError(result.message);
        firstName = named.ok ? named.firstName : null;
      } else {
        const athleteId = pick.kind === "athlete" ? pick.athlete.id : null;
        const result = await setProgramAthlete(organizationId, target.programId, athleteId);
        if (!result.ok) return setAthleteError(result.message);
        firstName = pick.kind === "athlete" ? pick.athlete.firstName : null;
        movedTo = result.startDate;
      }
      // B8 : les dates chevauchaient un programme publié du sportif, le début glisse au premier lundi
      // libre (enregistré avec le brouillon).
      if (movedTo) {
        const startDate = movedTo;
        update((current) => (isDraft(current) ? { ...current, startDate } : current));
      }
      router.refresh();
      if (then === "publish") {
        setPublishError(null);
        return setSheet("publish");
      }
      setSheet(null);
      toast(
        pick.kind === "new"
          ? `${firstName ?? "Le sportif"} est ajouté à tes sportifs : le programme est à lui.`
          : movedTo
            ? `Les repères sont maintenant ceux de ${firstName}. Pour ne pas chevaucher son programme publié, le début passe au ${longDay.format(asDate(movedTo))}.`
            : firstName
              ? `Les repères sont maintenant ceux de ${firstName}.`
              : "Sans sportif : on lit la règle seule.",
      );
    });
  };

  // Les fiches du PDF (tranche 6) : chaque réglage passe par le plan (enregistrement automatique).
  const athleteName = meta.athlete?.name ?? null;
  const pdfOpen = pdfView !== null;
  const fiches = useMemo(
    () => (pdfOpen ? allFiches(editorBook(plan, meta.publishContext, athleteName)) : []),
    [pdfOpen, plan, meta.publishContext, athleteName],
  );
  const mineFiches = plan.fiches?.mine ?? [];
  const editedId = pdfView !== null && typeof pdfView === "object" ? pdfView.fiche : null;
  const editedFiche = editedId ? (mineFiches.find((fiche) => fiche.id === editedId) ?? null) : null;
  // « Mes fiches enregistrées » : celles que ce programme n'a pas encore.
  const savedChoices = savedFiches.filter(
    (saved) => !mineFiches.some((fiche) => fiche.from === saved.id),
  );
  const previewHref =
    target.kind === "program"
      ? `${meta.base}/${target.programId}/apercu-pdf`
      : `${meta.base}/modeles/${target.templateId}/apercu-pdf`;
  const setFiches = (change: (settings: FicheSettings) => FicheSettings) =>
    update((current) => ({ ...current, fiches: change(current.fiches ?? EMPTY_FICHES) }));
  const newFicheId = () => localId("fiche", new Set(mineFiches.map((fiche) => fiche.id)));
  const openFiches = () => {
    setPdfView("fiches");
    void readSavedFiches(organizationId).then(setSavedFiches);
  };
  // Une fiche du coach entre dans le PDF : le toast dit sa page, calculée comme le PDF au format de
  // l'aperçu (les repères, en dernier, ne déplacent pas les pages d'avant).
  const addToPdf = (fiche: MineFiche) => {
    const done: { plan: ProgramDraft | ProgramPlan | null } = { plan: null };
    update((current) => {
      done.plan = { ...current, fiches: addMineFiche(current.fiches ?? EMPTY_FICHES, fiche) };
      return done.plan;
    });
    setPdfView("fiches");
    const page = done.plan
      ? fichePage(
          pdfBook(editorBook(done.plan, meta.publishContext, athleteName), previewFormat),
          `mine-${fiche.id}`,
        )
      : null;
    toast(page ? `Fiche ajoutée au PDF, p. ${page}.` : "Fiche ajoutée au PDF.");
  };
  const saveNewFiche = ({ title, text, keep }: { title: string; text: string; keep: boolean }) =>
    startTransition(async () => {
      let from: string | undefined;
      if (keep) {
        const result = await saveFiche(organizationId, {
          title: title.trim() || "Fiche sans titre",
          text,
        });
        if (!result.ok) return toast(result.message);
        from = result.id;
      }
      addToPdf({
        id: newFicheId(),
        title: title.trim(),
        text,
        on: true,
        ...(from ? { from } : {}),
      });
    });
  const saveEditedFiche = (id: string, title: string, text: string) => {
    setFiches((settings) => updateMineFiche(settings, id, { title: title.trim(), text }));
    setPdfView("fiches");
    toast("Fiche enregistrée.");
  };
  const removeFiche = (id: string) => {
    const index = mineFiches.findIndex((fiche) => fiche.id === id);
    const removed = mineFiches[index];
    if (!removed) return;
    setFiches((settings) => removeMineFiche(settings, id));
    setPdfView("fiches");
    toast("Fiche retirée du PDF.", {
      action: {
        label: "Annuler",
        onClick: () =>
          setFiches((settings) =>
            settings.mine.some((fiche) => fiche.id === id)
              ? settings
              : {
                  ...settings,
                  mine: [...settings.mine.slice(0, index), removed, ...settings.mine.slice(index)],
                },
          ),
      },
    });
  };

  const menuItems: MoreMenuItem[] =
    target.kind === "program"
      ? [
          {
            label: "Enregistrer comme modèle",
            icon: LayoutTemplate,
            highlighted: true,
            onSelect: () => setSheet("save-template"),
          },
          {
            label: "Dupliquer le programme",
            icon: Copy,
            onSelect: () =>
              startTransition(async () => {
                await editor.flush();
                const result = await duplicateProgram(organizationId, target.programId);
                if (!result.ok) return toast(result.message);
                // La copie prend la place de l'original (10/12) : son retour mène à la liste.
                const href = `${meta.base}/${result.programId}`;
                markReplace(href);
                router.replace(href);
              }),
          },
          { label: "Renommer", icon: Pencil, onSelect: () => setSheet("rename") },
          // D-180 : un même programme change d'objectif dans l'année (marathon, force, Hyrox).
          { label: "Changer la discipline", icon: Shapes, onSelect: () => setSheet("discipline") },
          // Revue MVP du 13/11 (C3, C4) : les dates et l'objectif se changent après la création.
          { label: "Modifier les dates", icon: CalendarClock, onSelect: () => setSheet("dates") },
          { label: "Modifier l'objectif", icon: Flag, onSelect: () => setSheet("goal") },
          {
            label: "Archiver",
            icon: Archive,
            destructive: true,
            onSelect: () => setSheet("archive"),
          },
        ]
      : [
          { label: "Renommer", icon: Pencil, onSelect: () => setSheet("rename") },
          { label: "Changer la discipline", icon: Shapes, onSelect: () => setSheet("discipline") },
          {
            label: "Archiver le modèle",
            icon: Archive,
            destructive: true,
            onSelect: () => setSheet("archive"),
          },
        ];

  // Téléphone : le PDF (version publiée, un seul fichier depuis D-211) dans « ··· », la ligne des
  // boutons étant pleine ; deux formats depuis la tranche 6.
  const pdfBase = target.kind === "program" ? `${meta.base}/${target.programId}/pdf` : null;
  const phoneMenuItems: MoreMenuItem[] =
    pdfBase && meta.publication
      ? [
          {
            label: "PDF au format téléphone",
            icon: Smartphone,
            onSelect: () => window.open(pdfBase, "_blank", "noopener"),
          },
          {
            label: "PDF A4 à imprimer",
            icon: Printer,
            onSelect: () => window.open(`${pdfBase}?format=a4`, "_blank", "noopener"),
          },
          ...menuItems,
        ]
      : menuItems;

  const copyCoory = () =>
    target.kind === "template" &&
    startTransition(async () => {
      const result = await duplicateTemplate(organizationId, "program", target.templateId);
      if (!result.ok) return toast(result.message);
      toast("Modèle dupliqué dans Mes modèles.");
      // La copie prend la place du modèle Coory (10/12) : son retour mène à la liste, sans aller-retour.
      markReplace(`${meta.base}/modeles/${result.templateId}`);
      router.replace(`${meta.base}/modeles/${result.templateId}`);
    });

  // ---------------------------------------------------------------------------
  // Morceaux
  // ---------------------------------------------------------------------------
  // Bandeau (ordinateur) : une pilule 32 px « Publié v1 · ● Modifications non publiées ».
  const statePill = (
    <span className="flex h-8 shrink-0 items-center gap-2 rounded-[9px] bg-surface-2 px-3 text-[12.5px] font-medium whitespace-nowrap text-text-2">
      {readOnly && target.kind === "program" ? (
        "Archivé"
      ) : readOnly ? (
        <>
          <span className="font-semibold text-violet-text">Coory</span>
          <span aria-hidden className="text-dlg-disabled">
            ·
          </span>
          <span className="flex items-center gap-[7px]">
            <Lock aria-hidden size={13} strokeWidth={2} />
            Lecture seule
          </span>
        </>
      ) : target.kind === "template" ? (
        <span className="font-semibold text-text">Mes modèles</span>
      ) : meta.publication ? (
        <>
          <span className="font-semibold text-text">Publié v{meta.publication.number}</span>
          {unpublished ? (
            <>
              <span aria-hidden className="text-dlg-disabled">
                ·
              </span>
              {/* Plus de pastilles (16/11/2026) : la phrase dans le violet des états. */}
              <span className="font-medium text-violet-text">Modifications non publiées</span>
            </>
          ) : null}
        </>
      ) : (
        <span className="font-semibold text-text">Brouillon</span>
      )}
    </span>
  );
  // Téléphone : des pilules blanches séparées (« Hyrox », « Publié v1 », « ● Non publié »).
  const phonePill =
    "flex h-[26px] items-center gap-1.5 rounded-[7px] bg-surface px-2.5 text-[12.5px] whitespace-nowrap";
  // Pas de pilule de discipline tant que le programme n'en a pas (« other », tranche 5) ; une page
  // blanche montre celle de ses séances écrites, calculée comme à l'enregistrement.
  const chosen = chosenDiscipline(settleDiscipline(plan));
  const phonePills = (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {chosen ? (
        <span
          className={`${phonePill} font-semibold ${disciplineStyles[chosen].tint} ${disciplineStyles[chosen].text}`}
        >
          {disciplineLabels[chosen]}
        </span>
      ) : null}
      {readOnly && target.kind === "program" ? (
        <span className={`${phonePill} font-semibold text-text`}>Archivé</span>
      ) : readOnly ? (
        <span className={`${phonePill} font-medium text-text-2`}>
          <span className="font-semibold text-violet-text">Coory</span>
          <Lock aria-hidden size={12} strokeWidth={2} />
          Lecture seule
        </span>
      ) : target.kind === "template" ? (
        <span className={`${phonePill} font-semibold text-text`}>Mes modèles</span>
      ) : meta.publication ? (
        <>
          <span className={`${phonePill} font-semibold text-text`}>
            Publié v{meta.publication.number}
          </span>
          {unpublished ? (
            <span className={`${phonePill} bg-violet-soft font-semibold text-violet-text`}>
              Non publié
            </span>
          ) : null}
        </>
      ) : (
        <span className={`${phonePill} font-semibold text-text`}>Brouillon</span>
      )}
    </span>
  );

  const metaLine = [
    meta.athlete?.name,
    meta.mode === "template"
      ? `${meta.templateSource === "coory" ? "Modèle Coory" : "Mes modèles"} · sans sportif ni dates`
      : null,
    draft
      ? `${dayMonth.format(asDate(draft.startDate))} → ${dayMonth.format(
          asDate(programLastDay(draft.startDate, plan.weeks.length)),
        )}`
      : null,
    `${plan.weeks.length} semaine${plan.weeks.length > 1 ? "s" : ""}`,
    `${plan.sessionsPerWeek} séance${plan.sessionsPerWeek > 1 ? "s" : ""} par semaine`,
    draft?.goal?.raceName
      ? `objectif ${draft.goal.raceName}${draft.goal.raceDate ? `, ${dayMonth.format(asDate(draft.goal.raceDate))}` : ""}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const disciplinePill = (discipline: Discipline) => (
    <span
      className={`${pill} text-[12px] ${disciplineStyles[discipline].tint} ${disciplineStyles[discipline].text}`}
    >
      {disciplineLabels[discipline]}
    </span>
  );

  const saveLabel =
    readOnly || (editor.status === "saved" && editor.revision === openedRevision) ? null : (
      <span
        aria-live="polite"
        className={`text-[12.5px] whitespace-nowrap ${
          editor.status === "error" || editor.status === "conflict"
            ? "font-semibold text-alert"
            : "text-faint"
        }`}
      >
        {saveStatusLabel(editor.status)}
        {editor.status === "error" ? (
          <button type="button" onClick={editor.retry} className="ml-1.5 underline">
            Réessayer
          </button>
        ) : null}
        {editor.status === "conflict" ? (
          <button type="button" onClick={() => router.refresh()} className="ml-1.5 underline">
            Recharger
          </button>
        ) : null}
      </span>
    );
  // ---------------------------------------------------------------------------
  // Semaines et séances
  // ---------------------------------------------------------------------------
  const weekPhase = week ? phaseOfWeek(plan.phases, week.index) : null;
  const daysContext: DaysContext = {
    firstName: meta.athlete?.firstName ?? "ton sportif",
    availableDays: meta.publishContext?.availableDays ?? [],
    startDate: draft?.startDate ?? null,
  };
  const dates = draft ? { startDate: draft.startDate, today: meta.today } : undefined;
  const switchMode = (item: Week) => {
    setWeekIndex(item.index);
    if (item.scheduling === "ordered") return setProposal(true);
    setSheet("ordered");
  };
  const toOrdered = () => {
    if (!week) return;
    update((current) => ({
      ...current,
      weeks: current.weeks.map((item) => (item.index === week.index ? setWeekOrdered(item) : item)),
    }));
    setDayPicker(null);
    toast(`Semaine ${week.index} : dans l'ordre, sans jour fixe.`);
  };
  const fixDays = (days: Map<string, Weekday>, scope: ScheduleScope) => {
    if (!week) return;
    update((current) => {
      const weeks = current.weeks.map((item) =>
        item.index === week.index ? setWeekFixed(item, days) : item,
      );
      return {
        ...current,
        weeks:
          scope === "week"
            ? weeks
            : applyWeekSchedule(weeks, current.phases, week.index, scope, dates),
      };
    });
    setProposal(false);
    toast(
      scope === "week"
        ? `Jours fixés pour la semaine ${week.index}.`
        : "Jours fixés ; les semaines passées n'ont pas changé.",
    );
  };
  const applyDay = (key: string, choice: DayChoice, scope: ScheduleScope) => {
    if (!week) return;
    const slot = week.sessions.findIndex((item) => item.key === key);
    if (slot < 0) return;
    // Ce qui a vraiment changé ailleurs : semaines touchées et copies créées (semaines où la séance
    // n'était pas). Le message le dit, sans promettre plus.
    let others = 0;
    let copies = 0;
    update((current) => {
      const weeks = applySessionDay(
        current.weeks,
        current.phases,
        week.index,
        slot,
        choice,
        scope,
        dates,
      );
      ({ others, copies } = dayApplicationReach(current.weeks, weeks, week.index));
      return { ...current, weeks };
    });
    setDayPicker(null);
    const title = week.sessions[slot]?.title ?? "La séance";
    toast(
      scope === "week"
        ? "Jour de la séance enregistré."
        : others === 0
          ? "Jour enregistré pour cette semaine : aucune autre semaine ne pouvait changer (passées ou rendez-vous du coach)."
          : copies > 0
            ? `« ${title} » est placée dans ${others} autre${others > 1 ? "s" : ""} semaine${others > 1 ? "s" : ""} (${copies} copie${copies > 1 ? "s" : ""} créée${copies > 1 ? "s" : ""}).`
            : `Jour appliqué à cette semaine et à ${others} autre${others > 1 ? "s" : ""}.`,
    );
  };
  // Semaines (hors celle-ci, non passées) que « Appliquer ce jour à » changera, par portée.
  const reachable = () => {
    const count = (inScope: (index: number) => boolean) =>
      plan.weeks.filter(
        (item) =>
          item.index !== week?.index &&
          inScope(item.index) &&
          !(dates && isPastWeek(dates.startDate, item.index, dates.today)),
      ).length;
    return {
      phase: weekPhase
        ? count((index) => weekPhase.weekFrom <= index && index <= weekPhase.weekTo)
        : 0,
      program: count(() => true),
    };
  };
  const readingSession = (() => {
    const target = reading ? plan.weeks.find((item) => item.index === reading.week) : undefined;
    const list = target ? orderedSessions(target) : [];
    const position = list.findIndex((item) => item.key === reading?.key);
    return target && position >= 0
      ? { session: list[position], position: position + 1, week: target.index }
      : null;
  })();
  const pickerSession = dayPicker ? ordered.find((item) => item.key === dayPicker) : undefined;

  const pastWeekNote = (item: Week) =>
    !readOnly && meta.publication && locked(item.index) ? (
      <p className="flex items-start gap-2.5 rounded-[12px] bg-warn-soft px-3 py-2.5 text-[12.5px] leading-[1.45] text-text-2">
        <History aria-hidden size={15} strokeWidth={2} className="mt-px shrink-0 text-warn" />
        <span>
          Semaine passée : {athleteFirstName} l&apos;a déjà vécue. Ce que tu changes ici remplacera
          son historique à la prochaine publication.
        </span>
      </p>
    ) : null;

  // Le « ⋯ » d'une semaine (maquette weekMenuSheet), et ses gestes.
  const duplicateWeek = (index: number) => {
    const made = { index: null as number | null, reason: null as "max" | "past" | null };
    update((current) => {
      const result = duplicateWeekAfter(current, index, locked);
      made.index = result.index;
      made.reason = result.reason ?? null;
      return result.plan;
    });
    const at = made.index;
    if (made.reason === "past") {
      return toast(
        `La semaine ${index + 1} est déjà passée : la copie la remplacerait. Duplique une semaine à venir.`,
      );
    }
    if (at === null) return toast(`${MAX_WEEKS} semaines au plus.`);
    toast(`Semaine dupliquée : c'est la semaine ${at}.`, {
      action: { label: "Annuler", onClick: () => update((current) => removeWeek(current, at)) },
    });
  };
  const weekMenu = (item: Week) => (
    <WeekMenu
      week={item}
      weeksCount={plan.weeks.length}
      onDuplicate={() => duplicateWeek(item.index)}
      onEvolve={() => {
        setWeekIndex(item.index);
        setSheet("evolve");
      }}
      onSchedule={() => switchMode(item)}
      onLight={() => update((current) => setWeekLight(current, item.index, !item.light))}
      onRename={() => {
        setWeekIndex(item.index);
        setSheet("rename-week");
      }}
      onRemove={() => {
        if (plan.weeks.length <= 1) return toast("Il faut garder au moins une semaine.");
        setWeekIndex(item.index);
        setSheet("remove-week");
      }}
    />
  );

  // Le « ⋯ » d'une case (maquette sesMenuSheet), et ses gestes.
  const duplicateFromMenu = () => {
    if (!week || !session) return;
    if (full) return tooMany();
    const day = week.scheduling === "fixed" ? sessionDay(session) : null;
    if (day && !dayHasRoom(week, day))
      return toast(`${MAX_SESSIONS_PER_DAY} séances au plus par jour.`);
    const made = { key: null as string | null };
    update((current) => {
      const result = duplicateSession(current, week.index, session.key);
      made.key = result.key;
      return result.plan;
    });
    if (made.key) toast("Séance dupliquée.");
  };
  const copyFollowing = () => {
    if (!week || !session) return;
    const done = { copied: 0, skipped: 0, added: new Set<string>() };
    update((current) => {
      const result = copyToFollowingWeeks(current, week.index, session.key, locked);
      done.skipped = result.skipped;
      const before = new Set(current.weeks.flatMap((item) => item.sessions.map((s) => s.key)));
      done.copied = result.copied;
      done.added = new Set(
        result.plan.weeks
          .flatMap((item) => item.sessions.map((s) => s.key))
          .filter((key) => !before.has(key)),
      );
      return result.plan;
    });
    const added = done.added;
    toast(
      `${copiedMessage(done.copied, week, session.key)}${done.skipped > 0 ? " Les semaines passées n'ont pas changé." : ""}`,
      done.copied > 0
        ? {
            action: {
              label: "Annuler",
              onClick: () =>
                update((current) => ({
                  ...current,
                  weeks: current.weeks.map((item) => ({
                    ...item,
                    sessions: item.sessions.filter((s) => !added.has(s.key)),
                  })),
                })),
            },
          }
        : undefined,
    );
  };

  const programActions = (phone: boolean) =>
    readOnly && target.kind === "program" ? null : readOnly ? (
      <button
        type="button"
        onClick={copyCoory}
        disabled={pending}
        className={
          phone
            ? "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] bg-cta px-4 text-[14.5px] font-semibold text-on-cta"
            : "inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-cta px-3.5 text-[12.5px] font-semibold text-on-cta"
        }
      >
        <Copy aria-hidden size={13} strokeWidth={2} />
        Dupliquer dans Mes modèles
      </button>
    ) : (
      <>
        {target.kind === "program" ? (
          <>
            <Link
              href={meta.athleteHref ?? "#"}
              aria-disabled={!meta.publication}
              className={`${phone ? "inline-flex h-11 items-center gap-2 rounded-[12px] bg-surface px-3.5 text-[14px] font-semibold text-text inset-ring inset-ring-field-ring" : smallButton} ${meta.publication ? "" : "pointer-events-none text-faint"}`}
            >
              <Eye aria-hidden size={phone ? 16 : 13} strokeWidth={2} />
              Aperçu
            </Link>
            {phone ? null : meta.publication ? (
              // PDF tiré de la version PUBLIÉE (phase 5) : le brouillon en cours n'y est pas.
              <ProgramPdfButton
                base={`${meta.base}/${target.programId}/pdf`}
                className={smallButton}
              />
            ) : (
              <button
                type="button"
                disabled
                title="Publie le programme pour générer le PDF."
                className={smallButton}
              >
                <FileDown aria-hidden size={13} strokeWidth={2} />
                PDF
              </button>
            )}
          </>
        ) : null}
        <MoreMenu
          label={
            target.kind === "program"
              ? "Plus d'actions sur le programme"
              : "Plus d'actions sur le modèle"
          }
          title={plan.title}
          items={menuItems}
        />
      </>
    );
  const sheets = (
    <>
      <SessionMenu
        open={sheet === "session-menu"}
        onClose={() => setSheet(null)}
        week={week ?? null}
        sessionKey={session?.key ?? null}
        weeksCount={plan.weeks.length}
        onSaveTemplate={() => setSheet("save-session-template")}
        onDuplicate={duplicateFromMenu}
        onCopyFollowing={copyFollowing}
        onMove={() => {
          if (!session) return;
          if (week?.scheduling === "fixed") setDayPicker(session.key);
          else setSheet("place");
        }}
        onRemove={() => week && session && removeWithUndo(session.key, week.index)}
      />
      <PlaceMenu
        open={sheet === "place"}
        onClose={() => setSheet(null)}
        week={week ?? null}
        sessionKey={session?.key ?? null}
        onPlace={(from, to) =>
          week && update((current) => moveSessionTo(current, week.index, from, to))
        }
      />
      <TextSheet
        open={sheet === "save-session-template"}
        onClose={() => setSheet(null)}
        title="Enregistrer comme modèle de séance"
        label="Nom du modèle"
        initial={session?.title ?? ""}
        confirmLabel="Enregistrer le modèle"
        hint="Il apparaîtra dans Programmes, onglet « Modèles de séance », et dans la bibliothèque de chaque séance, onglet « Modèles »."
        pending={pending}
        onConfirm={(title) =>
          session &&
          startTransition(async () => {
            const result = await saveSessionAsTemplate(organizationId, session, title);
            setSheet(null);
            toast(result.ok ? `Modèle « ${title} » enregistré dans Mes modèles.` : result.message);
          })
        }
      />
      <TextSheet
        open={sheet === "rename-week"}
        onClose={() => setSheet(null)}
        title={`Renommer la semaine ${week?.index ?? ""}`}
        label="Nom de la semaine"
        initial={week ? (weekName(plan, week.index) ?? "") : ""}
        confirmLabel="Renommer"
        optional
        hint={plan.phases.length > 0 ? "Vide, la semaine reprend le nom de sa phase." : undefined}
        onConfirm={(name) => {
          if (week) update((current) => renameWeek(current, week.index, name || null));
          setSheet(null);
        }}
      />
      <EvolveSheet
        open={sheet === "evolve"}
        onClose={() => setSheet(null)}
        plan={plan}
        weekIndex={week?.index ?? 1}
        onApply={(increments, lightOn) => {
          if (!week) return;
          const done = { changed: 0, skipped: 0, previous: [] as SessionDraft[] };
          update((current) => {
            const result = applyEvolution(current, week.index, increments, lightOn, locked);
            done.changed = result.changed;
            done.skipped = result.skipped;
            done.previous = result.previous;
            return result.plan;
          });
          setSheet(null);
          const past = done.skipped > 0 ? " Les semaines passées n'ont pas changé." : "";
          if (done.changed === 0) {
            toast(
              done.skipped > 0
                ? "Rien n'a changé : les semaines suivantes sont passées."
                : "Rien n'a changé : les semaines suivantes n'ont pas ces séances.",
            );
            return;
          }
          // « Annuler » (relecture de la tranche 4) : chaque séance touchée reprend sa version
          // d'avant, si elle est encore là.
          const previous = new Map(done.previous.map((item) => [item.key, item]));
          toast(`Semaines ${week.index + 1} à ${plan.weeks.length} mises à jour.${past}`, {
            action: {
              label: "Annuler",
              onClick: () =>
                update((current) => ({
                  ...current,
                  weeks: current.weeks.map((item) => ({
                    ...item,
                    sessions: item.sessions.map((s) => previous.get(s.key) ?? s),
                  })),
                })),
            },
          });
        }}
      />
      <TextSheet
        open={sheet === "rename"}
        onClose={() => setSheet(null)}
        title={target.kind === "program" ? "Renommer le programme" : "Renommer le modèle"}
        label="Titre"
        initial={plan.title}
        confirmLabel="Renommer"
        // Revue MVP du 13/11 (C21) : un programme publié garde son ancien titre jusqu'à la publication.
        hint={
          meta.publication
            ? "Le nouveau titre apparaîtra dans la fiche et le PDF à la prochaine publication."
            : undefined
        }
        onConfirm={(title) => {
          update((current) => ({ ...current, title }));
          setSheet(null);
        }}
      />
      <DisciplineSheet
        open={sheet === "discipline"}
        onClose={() => setSheet(null)}
        title="Changer la discipline"
        initial={chosenDiscipline(plan.discipline)}
        hint={
          meta.publication
            ? "La nouvelle discipline apparaîtra dans la fiche et le PDF à la prochaine publication."
            : undefined
        }
        onConfirm={(discipline) => {
          update((current) => ({ ...current, discipline }));
          setSheet(null);
        }}
      />
      {draft ? (
        <DatesSheet
          open={sheet === "dates"}
          onClose={() => setSheet(null)}
          startDate={draft.startDate}
          weeksCount={plan.weeks.length}
          others={meta.publishContext?.otherPublished ?? []}
          published={meta.publication !== null}
          onConfirm={(startDate) => {
            update((current) => ({ ...current, startDate }));
            setSheet(null);
            toast("Dates du programme modifiées.");
          }}
        />
      ) : null}
      {draft ? (
        <GoalSheet
          open={sheet === "goal"}
          onClose={() => setSheet(null)}
          goal={draft.goal}
          hyrox={
            plan.discipline === "hyrox" ||
            plan.weeks.some((item) =>
              item.sessions.some((s) => sessionDiscipline(s.content) === "hyrox"),
            )
          }
          onConfirm={(goal) => {
            update((current) => ({ ...current, goal }));
            setSheet(null);
            toast("Objectif du programme enregistré.");
          }}
        />
      ) : null}
      <ConfirmDialog
        open={sheet === "remove-week"}
        onClose={() => setSheet(null)}
        title={`Supprimer la semaine ${week?.index ?? ""} ?`}
        confirmLabel="Supprimer la semaine"
        icon={Trash2}
        onConfirm={() => {
          if (week) {
            update((current) => removeWeek(current, week.index));
            setWeekIndex(Math.max(1, week.index - 1));
            // Remplace le message d'avant et son « Annuler », qui viserait une semaine décalée
            // (relecture de la tranche 4).
            toast("Semaine supprimée.");
          }
          setSheet(null);
        }}
      >
        {week && week.sessions.length > 0
          ? `Ses ${week.sessions.length} séance${week.sessions.length > 1 ? "s sont supprimées" : " est supprimée"} du brouillon, et les semaines suivantes remontent d'un cran.`
          : "Les semaines suivantes remontent d'un cran."}
      </ConfirmDialog>
      <ConfirmDialog
        open={sheet === "ordered"}
        onClose={() => setSheet(null)}
        title={`Semaine ${week?.index ?? ""} dans l'ordre ?`}
        confirmLabel="Retirer les jours"
        icon={CalendarDays}
        onConfirm={() => {
          toOrdered();
          setSheet(null);
        }}
      >
        Les jours fixés des séances sont retirés ; {athleteFirstName} fera les séances dans
        l&apos;ordre, au jour de son choix. Une séance avec le coach garde son rendez-vous.
      </ConfirmDialog>
      <TextSheet
        open={sheet === "save-template"}
        onClose={() => setSheet(null)}
        title="Enregistrer comme modèle"
        label="Nom du modèle"
        initial={plan.title}
        confirmLabel="Enregistrer le modèle"
        hint="Il apparaîtra dans Programmes, onglet « Modèles de programme », et au départ de chaque nouveau programme. Aucun sportif n'y est lié."
        pending={pending}
        onConfirm={(title) =>
          target.kind === "program" &&
          startTransition(async () => {
            await editor.flush();
            const result = await saveProgramAsTemplate(organizationId, target.programId, title);
            setSheet(null);
            toast(
              result.ok
                ? `Modèle « ${title} » enregistré : il est dans Programmes, onglet « Modèles de programme ».`
                : result.message,
            );
          })
        }
      />
      <ConfirmDialog
        open={sheet === "archive"}
        onClose={() => setSheet(null)}
        title={target.kind === "program" ? "Archiver ce programme ?" : "Archiver ce modèle ?"}
        confirmLabel="Archiver"
        icon={Archive}
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            await editor.flush();
            const result =
              target.kind === "program"
                ? await archiveProgram(organizationId, target.programId)
                : await archiveTemplate(organizationId, "program", target.templateId);
            if (!result.ok) return toast(result.message);
            toast(target.kind === "program" ? "Programme archivé." : "Modèle archivé.");
            router.push(
              target.kind === "program" ? meta.base : `${meta.base}?onglet=modeles-programme`,
            );
          })
        }
      >
        {target.kind === "program"
          ? "Il quitte la liste des programmes et la fiche du sportif. Ses versions publiées restent conservées."
          : "Il ne sera plus proposé. Les programmes déjà créés avec lui ne changent pas."}
      </ConfirmDialog>
      {draft ? (
        <PublishSheet
          open={sheet === "publish"}
          onClose={closePublish}
          version={nextVersion}
          weeks={plan.weeks.length}
          sessions={sessionCount}
          issues={issues}
          pending={pending}
          error={publishError}
          onConfirm={publish}
          onSee={(index) => {
            closePublish();
            revealWeek(index);
          }}
          start={{
            date: draft.startDate,
            today: meta.today,
            onChange: (startDate) => {
              startBeforePublish.current ??= draft.startDate;
              update((current) => (isDraft(current) ? { ...current, startDate } : current));
            },
          }}
        />
      ) : null}
      {meta.athletes ? (
        <>
          <AthleteSheet
            open={sheet === "athlete"}
            onClose={() => setSheet(null)}
            athletes={meta.athletes}
            current={meta.athleteId}
            title="Pour qui ? (facultatif)"
            subtitle="Avec un sportif, les repères deviennent ses allures, ses watts et ses charges."
            allowNone
            pending={pending}
            error={athleteError}
            onPick={(pick) => pickAthlete(pick, null)}
          />
          <AthleteSheet
            open={sheet === "publish-athlete"}
            onClose={() => setSheet(null)}
            athletes={meta.athletes}
            current={meta.athleteId}
            title="Publier pour qui ?"
            subtitle="Choisis le sportif qui recevra ce programme. Pour le garder sans sportif, enregistre-le comme modèle."
            allowNone={false}
            pending={pending}
            error={athleteError}
            onPick={(pick) => pickAthlete(pick, "publish")}
            footer={
              <button
                type="button"
                onClick={() => setSheet("save-template")}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-[13px] px-4 text-[15px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.98]"
              >
                <LayoutTemplate aria-hidden size={16} strokeWidth={2} />
                Enregistrer comme modèle
              </button>
            }
          />
        </>
      ) : null}
    </>
  );

  // Téléphone : l'en-tête du programme (titre, dates, version, actions), en tête de la semaine.
  const phoneHead = (
    <>
      <div className="flex flex-col gap-1.5 px-1">
        <h2 className="text-[24px] leading-[1.15] font-bold tracking-[-0.02em] text-text">
          {plan.title}
        </h2>
        <p className="text-[13.5px] text-muted">
          {[
            meta.athlete?.name,
            draft
              ? `${dayMonth.format(asDate(draft.startDate))} → ${dayMonth.format(asDate(programLastDay(draft.startDate, plan.weeks.length)))}`
              : `${plan.weeks.length} semaines`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {phonePills}
        {saveLabel ? <span className="mt-0.5">{saveLabel}</span> : null}
      </div>
      {meta.athletes && !readOnly ? (
        <AthleteField
          phone
          name={meta.athlete?.name ?? null}
          onOpen={() => {
            setAthleteError(null);
            setSheet("athlete");
          }}
        />
      ) : null}
      <div className="flex gap-2">
        {target.kind === "template" ? (
          // « Utiliser » (C25, D-178 ; tranche 5) : le Départ, avec ce modèle choisi.
          <Link
            href={`${meta.base}/nouveau?modele=${target.templateId}`}
            className={`${readOnly ? phoneButtonFit : phoneButton} bg-surface text-text inset-ring inset-ring-field-ring`}
          >
            Utiliser
          </Link>
        ) : null}
        {readOnly ? (
          target.kind === "template" ? (
            <button
              type="button"
              onClick={copyCoory}
              disabled={pending}
              className={`${phoneButton} bg-cta text-on-cta`}
            >
              Dupliquer dans Mes modèles
            </button>
          ) : (
            <UnarchiveButton phone />
          )
        ) : (
          <>
            {target.kind === "program" ? (
              <>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent(PUBLISH_EVENT))}
                  className={`${phoneButton} bg-cta text-on-cta`}
                >
                  Publier
                </button>
                <Link
                  href={meta.athleteHref ?? "#"}
                  aria-disabled={!meta.publication}
                  className={`${phoneButton} bg-surface inset-ring inset-ring-field-ring ${meta.publication ? "text-text" : "pointer-events-none text-faint"}`}
                >
                  Aperçu
                </Link>
              </>
            ) : null}
            <MoreMenu
              label={
                target.kind === "program"
                  ? "Plus d'actions sur le programme"
                  : "Plus d'actions sur le modèle"
              }
              title={plan.title}
              items={phoneMenuItems}
            />
          </>
        )}
      </div>
    </>
  );

  // ---------------------------------------------------------------------------
  // Rendu
  // ---------------------------------------------------------------------------
  return (
    <>
      {/* Téléphone : le même retour que l'ordinateur (revue MVP du 13/11, C8) : la page d'où l'on
          vient, en enregistrant d'abord ce qui attend (C7) ; venu de la fiche du sportif, elle (B15). */}
      <MobileBarTitle>
        <BackGuardProvider value={leave}>
          <BackLink href={backHref} label={backLabel} variant="bar" />
        </BackGuardProvider>
      </MobileBarTitle>
      {readOnly && target.kind === "program" ? null : (
        <MobileBarTool>
          <button
            type="button"
            aria-label="Aperçu du PDF"
            onClick={openPreview}
            className="grid size-10 place-items-center rounded-xl text-text-2"
          >
            <FileText aria-hidden size={18} strokeWidth={1.9} />
          </button>
        </MobileBarTool>
      )}

      {/* Ordinateur : la carte du programme. */}
      <section className={`${card} hidden items-center gap-3.5 py-4 pr-[18px] pl-5 lg:flex`}>
        {meta.athlete ? (
          <Avatar name={meta.athlete.name} photoPath={meta.athlete.photoPath} size="menu" />
        ) : (
          <span className="grid size-[46px] shrink-0 place-items-center rounded-[14px] bg-lib-lavender text-violet-text">
            <FileText aria-hidden size={20} strokeWidth={1.7} />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="truncate text-[19px] leading-[1.2] font-semibold tracking-[-0.015em] text-text">
              {plan.title}
            </h2>
            {chosen ? disciplinePill(chosen) : null}
          </div>
          <p className="text-[13px] leading-[1.4] text-muted">{metaLine}</p>
        </div>
        {saveLabel}
        {statePill}
        {readOnly ? null : programActions(false)}
      </section>

      {/* Téléphone : l'en-tête du programme. */}
      <div className="flex flex-col gap-3 lg:hidden">{phoneHead}</div>

      <ProgramAgenda
        plan={plan}
        readOnly={readOnly}
        startDate={startDate}
        currentWeek={currentWeek}
        selected={desktop ? openKey : sessionKey}
        coachLabel={coachLabel}
        weekNote={pastWeekNote}
        weekMenu={readOnly ? undefined : weekMenu}
        onOpen={(key, index) =>
          readOnly
            ? setReading({ key, week: index })
            : desktop
              ? openOnDesk(key)
              : void openSession(key)
        }
        onClose={closeOnDesk}
        editor={
          opened && sessionMeta
            ? {
                key: opened.session.key,
                weekIndex: opened.week.index,
                node: (closable) => (
                  <BlocksSessionEditor
                    meta={sessionMeta}
                    embedded={{
                      onClose: closeOnDesk,
                      // « Dupliquer la séance » : la copie est dans la même semaine.
                      onOpen: (key) => openOnDesk(key, opened.week.index),
                      closable,
                    }}
                  />
                ),
              }
            : null
        }
        onDelete={readOnly ? undefined : removeWithUndo}
        onSessionMenu={
          readOnly
            ? undefined
            : (key, index) => {
                setWeekIndex(index);
                setSessionKey(key);
                setSheet("session-menu");
              }
        }
        onAdd={readOnly ? undefined : addOnDay}
        onAddWeek={
          readOnly
            ? undefined
            : () => {
                update((current) => addWeekCopy(current));
                toast(`Semaine ${plan.weeks.length + 1} ajoutée.`);
              }
        }
        focusWeek={meta.focus.week}
      />

      {sheets}
      {leaveDialog}
      <PdfPreview
        open={pdfView === "preview"}
        onClose={() => setPdfView(null)}
        href={previewHref}
        revision={editor.revision}
        format={previewFormat}
        onFormat={setPreviewFormat}
        ficheCount={fiches.filter((fiche) => fiche.on).length}
        onFiches={readOnly ? undefined : openFiches}
      />
      {readOnly ? null : (
        <>
          <FichesSheet
            open={pdfView === "fiches"}
            onClose={() => setPdfView("preview")}
            fiches={fiches}
            saved={savedChoices}
            onToggle={(key) => setFiches((settings) => toggleFiche(settings, key))}
            onEdit={(id) => setPdfView({ fiche: id })}
            onAdd={() => setPdfView({ fiche: null })}
            onUse={(saved) =>
              addToPdf({
                id: newFicheId(),
                title: saved.title,
                text: saved.text,
                on: true,
                from: saved.id,
              })
            }
          />
          <FicheSheet
            open={pdfView !== null && typeof pdfView === "object"}
            onClose={() => setPdfView("fiches")}
            fiche={editedFiche}
            pending={pending}
            onSave={({ title, text, keep }) =>
              editedFiche
                ? saveEditedFiche(editedFiche.id, title, text)
                : saveNewFiche({ title, text, keep })
            }
            onDelete={removeFiche}
          />
        </>
      )}
      <Overlay
        open={Boolean(pickerSession)}
        onClose={() => setDayPicker(null)}
        label="Jour de la séance"
        size="form"
      >
        <DialogBody>
          {pickerSession && week ? (
            <DayPicker
              key={pickerSession.key}
              session={pickerSession}
              week={week}
              phase={weekPhase}
              weeksCount={plan.weeks.length}
              context={daysContext}
              compact={false}
              reachable={reachable()}
              onValidate={(choice, scope) => applyDay(pickerSession.key, choice, scope)}
              onCancel={() => setDayPicker(null)}
            />
          ) : null}
        </DialogBody>
      </Overlay>
      <Overlay
        open={readingSession !== null}
        onClose={() => setReading(null)}
        label={readingSession?.session.title ?? "Séance"}
        size="form"
      >
        <DialogBody>
          {readingSession ? (
            <SessionDetail
              session={readingSession.session}
              variant="page"
              position={readingSession.position}
              week={`Semaine ${readingSession.week}`}
            />
          ) : null}
        </DialogBody>
      </Overlay>
      {week ? (
        <ProposeDaysDialog
          open={proposal}
          onClose={() => setProposal(false)}
          week={week}
          phase={weekPhase}
          context={daysContext}
          onFix={fixDays}
        />
      ) : null}
    </>
  );
}

// En-tête (ordinateur) : « Publier » pour un programme. Le bouton vit dans la carte d'en-tête de
// PageHeader ; il ouvre la fenêtre de l'éditeur par un événement de la page.
export function EditorHeaderActions({
  base,
  athlete = null,
}: {
  base: string;
  // Programme jamais publié : le champ « Pour qui ? » (le nom du sportif, null sans sportif).
  athlete?: { name: string | null } | null;
}) {
  const editor = useEditor();
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const { target, organizationId } = editor;
  const button =
    "inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-cta px-3.5 text-[12.5px] font-semibold text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.97] disabled:opacity-60 max-lg:hidden";
  const secondary =
    "inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-surface px-3.5 text-[12.5px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.97] max-lg:hidden";
  // « Aperçu du PDF » (tranche 6) : programme, modèle, modèle Coory ; la fenêtre vit dans l'éditeur.
  // Programme : sous 1440 px, l'icône seule (nommée), pour que le chemin de l'en-tête reste lisible à
  // côté de « Pour qui ? », « Enregistrer comme modèle » et « Publier ».
  const preview = (compact: boolean) => (
    <button
      type="button"
      aria-label="Aperçu du PDF"
      title="Aperçu du PDF"
      onClick={() => window.dispatchEvent(new CustomEvent(PREVIEW_EVENT))}
      className={`${secondary} ${compact ? "max-[1439px]:px-2.5" : ""}`}
    >
      <FileText aria-hidden size={13} strokeWidth={2} className="shrink-0" />
      <span className={compact ? "max-[1439px]:sr-only" : undefined}>Aperçu du PDF</span>
    </button>
  );
  // « Utiliser » un modèle de programme (revue MVP du 13/11, C25 ; D-178 ; tranche 5) : le Départ,
  // avec ce modèle choisi.
  const use =
    target.kind === "template" ? (
      <Link href={`${base}/nouveau?modele=${target.templateId}`} className={secondary}>
        <Plus aria-hidden size={13} strokeWidth={2.2} />
        Utiliser
      </Link>
    ) : null;
  // Modèle Coory (lecture seule) : l'action principale est de le copier dans Mes modèles.
  if (editor.readOnly && target.kind === "template") {
    return (
      <span className="flex items-center gap-2 max-lg:hidden">
        {use}
        {preview(false)}
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await duplicateTemplate(organizationId, "program", target.templateId);
              if (!result.ok) return toast(result.message);
              toast("Modèle dupliqué dans Mes modèles.");
              markReplace(`${base}/modeles/${result.templateId}`);
              router.replace(`${base}/modeles/${result.templateId}`);
            })
          }
          className={button}
        >
          <Copy aria-hidden size={13} strokeWidth={2} />
          Dupliquer dans Mes modèles
        </button>
      </span>
    );
  }
  if (editor.readOnly && target.kind === "program") return <UnarchiveButton phone={false} />;
  if (target.kind === "template")
    return (
      <span className="flex items-center gap-2 max-lg:hidden">
        {use}
        {preview(false)}
      </span>
    );
  if (editor.readOnly) return null;
  return (
    <span className="flex min-w-0 items-center gap-2 max-lg:hidden">
      {athlete ? (
        <AthleteField
          phone={false}
          name={athlete.name}
          onOpen={() => window.dispatchEvent(new CustomEvent(ATHLETE_EVENT))}
        />
      ) : null}
      {preview(true)}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent(SAVE_TEMPLATE_EVENT))}
        className={secondary}
      >
        <LayoutTemplate aria-hidden size={13} strokeWidth={2} />
        Enregistrer comme modèle
      </button>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent(PUBLISH_EVENT))}
        className={button}
      >
        <Upload aria-hidden size={13} strokeWidth={2.2} />
        Publier
      </button>
    </span>
  );
}

// Programme archivé : « Désarchiver » (phase 4) le remet en service (brouillon ou publié, comme avant).
function UnarchiveButton({ phone }: { phone: boolean }) {
  const editor = useEditor();
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const { target, organizationId } = editor;
  if (target.kind !== "program") return null;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await unarchiveProgram(organizationId, target.programId);
          if (!result.ok) return toast(result.message);
          toast(
            result.status === "draft"
              ? "Programme désarchivé : il redevient un brouillon."
              : "Programme désarchivé : il est de nouveau publié.",
          );
          router.refresh();
        })
      }
      className={
        phone
          ? `${phoneButton} gap-2 bg-cta text-on-cta disabled:opacity-60`
          : "inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-cta px-3.5 text-[12.5px] font-semibold text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.97] disabled:opacity-60 max-lg:hidden"
      }
    >
      <ArchiveRestore aria-hidden size={phone ? 16 : 13} strokeWidth={2} />
      Désarchiver
    </button>
  );
}
