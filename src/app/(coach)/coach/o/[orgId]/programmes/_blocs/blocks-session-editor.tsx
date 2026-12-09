"use client";

import { ArrowLeft, Clock, Copy, LayoutTemplate, PenLine, Trash2, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";

import { barBackClass, barBackIcon } from "@/components/layout/back-link";
import { MobileBarTitle } from "@/components/layout/mobile-bar";
import { MoreMenu } from "@/components/ui/more-menu";
import { ConfirmDialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { SPORT_CHOICES } from "@/domain/training/blocks/factory";
import { insertBlocks } from "@/domain/training/blocks/edit";
import { parseDurationInput, type FieldSpec } from "@/domain/training/blocks/fields";
import type { AthleteValues } from "@/domain/training/blocks/hints";
import { wordKey, type LearnedWord } from "@/domain/training/blocks/parse";
import type { SessionContentV3 } from "@/domain/training/blocks/schema";
import {
  isBlocksContent,
  sportChoice,
  templateBlocks,
  toBlocksSession,
  withDivision,
  withSport,
} from "@/domain/training/blocks/session";
import { hyroxDivisionLabels } from "@/domain/training/hyrox-official";
import {
  duplicateSession,
  findSession,
  removeSession,
  replaceSession,
} from "@/domain/training/plan-edit";
import type { ProgramDraft } from "@/domain/training/program-plan";
import { withEstimatedDuration } from "@/domain/training/session-duration";
import { HYROX_DIVISIONS, type HyroxDivision } from "@/domain/training/session-ids";
import type { SessionDraft } from "@/domain/training/session-v2";
import {
  archiveTemplate,
  duplicateTemplate,
  learnWord,
  saveSessionAsTemplate,
} from "@/features/programs/actions";
import type { LibraryChoice } from "@/features/programs/library-choices";
import type { SessionTemplateChoice } from "@/features/programs/templates";

import { useEditor } from "../_editor/editor-provider";
import { TextSheet } from "../_editor/editor-sheets";
import { SESSION_TITLE_MAX } from "../_session/inline-title";
import { programHref, sessionHref } from "../_session/links";
import { SaveState, useSafeLeave } from "../_session/safe-leave";
import { BlocksEditor } from "./blocks-editor";
import { FieldSheet } from "./field-sheet";
import { SessionHead, type SessionField } from "./session-head";

// La page d'une séance (tranche 2) : la tête (nom, discipline, charges Hyrox, totaux, « ⋯ »), puis
// l'éditeur en blocs, pour tous les sports. La séance vit dans le brouillon du programme (ou dans le
// modèle de programme) : chaque modification l'enregistre. Une séance encore en v2 s'affiche en
// blocs et s'écrit en blocs à sa première modification. Ordinateur : une carte ; téléphone : « ← Semaine
// 2 » dans la barre du haut, « Terminer » à côté du nom. Intégrée à l'agenda (ordinateur, tranche 4) :
// ni barre du téléphone ni « Terminer » ; « Dupliquer » ouvre la copie dans l'agenda, « Supprimer » ferme.

export type BlocksSessionMeta = {
  base: string;
  // Le programme, ou le modèle de programme (base …/modeles) : les adresses partent de `${base}/${id}`.
  programId: string;
  sessionKey: string;
  weekIndex: number;
  // Les repères du sportif (allures, bpm, kilos calculés) ; null dans un modèle de programme.
  athlete: AthleteValues | null;
  library: LibraryChoice[];
  // « Coory le retient » : les mots appris de l'organisation.
  learned: LearnedWord[];
  // Les modèles de séance lisibles (Mes modèles, puis ceux de Coory) : bibliothèque, onglet « Modèles ».
  templates: SessionTemplateChoice[];
  // Venu de la fiche du sportif : « Terminer » et le retour y ramènent.
  returnTo: { href: string; label: string } | null;
  // Venu de l'éditeur du programme, lui-même ouvert depuis la fiche (B15) : son retour vers la fiche.
  editorReturn?: string | null;
  // Un modèle de séance à moi (tranche 5) : la séance EST le modèle. Ni semaine ni rendez-vous ; le
  // menu duplique ou supprime le modèle. Le retour (returnTo) mène à l'onglet « Modèles de séance ».
  sessionTemplate?: { id: string } | null;
};

// La séance ouverte dans l'agenda de l'ordinateur, sous sa semaine (avec « Fermer la séance ») ou au
// milieu (semaines à gauche).
export type EmbeddedSession = {
  onClose: () => void;
  onOpen: (key: string) => void;
  closable: boolean;
};

type BlocksSession = SessionDraft & { content: SessionContentV3 };
type HeadSheet = { field: SessionField | "duration"; open: boolean; seq: number };

const DURATION_MIN = 5;
const DURATION_MAX = 600;

// La fiche d'une valeur de la séance (maquette editSpec : title, disc, hcat ; et la durée).
function headSpec(
  field: HeadSheet["field"],
  session: BlocksSession,
  learnedSports: string[],
): FieldSpec {
  const content = session.content;
  switch (field) {
    case "title":
      return {
        title: "Nom de la séance",
        input: "text",
        value: session.title,
        placeholder: "Ex. Fractionné 1000 m",
        presets: [],
      };
    case "sport":
      return {
        title: "Discipline de la séance",
        sub: "Pour un sport qui n'est pas dans la liste, écris son nom.",
        input: "text",
        value: "",
        current: content.sport === "other" ? `other:${content.sportName ?? ""}` : content.sport,
        placeholder: "Autre sport, ex. Padel",
        presets: [
          ...SPORT_CHOICES.map((choice) => ({ value: choice.sport, label: choice.label })),
          ...(content.sport === "other" && content.sportName
            ? [{ value: `other:${content.sportName}`, label: content.sportName }]
            : []),
          // Les sports écrits à la main avant, et les réponses « Un sport » : Coory les retient.
          ...learnedSports
            .filter((name) => !(content.sport === "other" && content.sportName === name))
            .map((name) => ({ value: `other:${name}`, label: name })),
        ],
      };
    case "division":
      return {
        title: "Charges Hyrox",
        sub: "Par défaut, les charges suivent la catégorie du sportif. Choisis une catégorie pour les fixer dans cette séance.",
        input: "choices",
        value: content.hyroxDivision ?? "athlete",
        presets: [
          { value: "athlete", label: "Catégorie du sportif" },
          ...HYROX_DIVISIONS.map((division) => ({
            value: division,
            label: hyroxDivisionLabels[division],
          })),
        ],
      };
    case "duration":
      return {
        title: "Durée de la séance",
        sub: session.durationManual
          ? "Écrite par toi : elle ne suit plus le contenu."
          : "Estimée d'après le contenu. Écris-la pour la fixer.",
        input: "number",
        value: String(session.durationMinutes),
        placeholder: "En minutes, ex. 50",
        presets: session.durationManual
          ? [{ value: "auto", label: "Calculer d'après le contenu" }]
          : [],
      };
  }
}

const isDivision = (value: string): value is HyroxDivision =>
  (HYROX_DIVISIONS as readonly string[]).includes(value);

export function BlocksSessionEditor({
  meta,
  embedded,
}: {
  meta: BlocksSessionMeta;
  embedded?: EmbeddedSession;
}) {
  const { plan, update, organizationId, readOnly, flush } = useEditor<ProgramDraft>();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const { leave, pending: leaving, dialog: leaveDialog } = useSafeLeave();
  const [sheet, setSheet] = useState<HeadSheet | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "template" | "delete">(null);
  const [learned, setLearned] = useState(meta.learned);

  const source = findSession(plan, meta.sessionKey)?.session ?? null;
  // Une séance encore en v2 : sa forme en blocs, la même tant qu'elle ne change pas (les identifiants
  // des blocs restent ceux qu'on voit).
  const session = useMemo(
    () => (source ? (toBlocksSession(source) as BlocksSession) : null),
    [source],
  );
  const backHref = meta.returnTo?.href ?? programHref(meta);

  if (!session) {
    return (
      <p className="rounded-[20px] bg-surface p-6 text-[14px] text-muted">
        Cette séance n&apos;est plus dans le brouillon du programme.
      </p>
    );
  }

  // Chaque modification recalcule la durée estimée, sauf si le coach l'a corrigée.
  const setSession = (change: (current: BlocksSession) => BlocksSession) =>
    update((current) => {
      const at = findSession(current, meta.sessionKey);
      if (!at) return current;
      const base = isBlocksContent(at.session.content)
        ? (at.session as BlocksSession)
        : (toBlocksSession(at.session) as BlocksSession);
      // Toujours en v2 : la forme affichée (mêmes identifiants de blocs que les fiches ouvertes).
      const shown = !isBlocksContent(at.session.content) && at.session === source ? session : base;
      return replaceSession(current, withEstimatedDuration(change(shown)));
    });
  const setContent = (change: (content: SessionContentV3) => SessionContentV3) =>
    setSession((current) => ({ ...current, content: change(current.content) }));
  const rename = (title: string) =>
    setSession((current) => ({ ...current, title: title.slice(0, SESSION_TITLE_MAX) }));

  // « Coory le retient » : la réponse vaut tout de suite, et s'enregistre pour l'organisation.
  const learn = (name: string, kind: LearnedWord["kind"], quiet = false) => {
    const key = wordKey(name);
    if (learned.some((word) => word.key === key && word.kind === kind)) return;
    setLearned((list) => [...list.filter((word) => word.key !== key), { key, kind, name }]);
    void learnWord(organizationId, { name, kind }).then((result) => {
      if (!result.ok) toast(result.message);
      else if (!quiet) {
        toast(
          `Retenu : « ${name} » est ${kind === "sport" ? "un sport" : "un exercice"}. Coory ne redemandera plus.`,
        );
      }
    });
  };
  const learnedSports = learned.filter((word) => word.kind === "sport").map((word) => word.name);

  // Bibliothèque, onglet « Modèles » (maquette v18) : une séance vide prend le nom, le type, le
  // contenu et le modèle d'origine (BR-10) ; une séance remplie reçoit ses blocs à la fin. « Annuler »
  // rend la séance d'avant.
  const templatePicks = meta.templates.map(({ id, source, title, detail }) => ({
    id,
    source,
    title,
    detail,
  }));
  const applyTemplate = (id: string) => {
    const choice = meta.templates.find((template) => template.id === id);
    if (!choice) return;
    const before = session;
    // Ajoutés à une séance remplie, les blocs gardent le sport du modèle.
    const fromTemplate = templateBlocks(
      choice.body,
      session.content.items.length === 0 ? undefined : session.content,
    );
    if (session.content.items.length === 0) {
      setSession((current) => ({
        ...current,
        title: choice.title.slice(0, SESSION_TITLE_MAX),
        sessionType: choice.body.sessionType,
        ...(choice.body.objective ? { objective: choice.body.objective } : {}),
        ...(choice.body.coachTip ? { coachTip: choice.body.coachTip } : {}),
        content: fromTemplate,
        sourceTemplate: { id: choice.id, version: choice.version },
      }));
    } else {
      const items = session.content.items;
      const result = insertBlocks(items, null, items.length, fromTemplate.items);
      if (result.error) return toast(result.error);
      if (!result.changed) return;
      setContent((current) => ({ ...current, items: result.items }));
    }
    toast(`Modèle « ${choice.title} » ajouté : tout reste modifiable.`, {
      action: { label: "Annuler", onClick: () => setSession(() => before) },
    });
  };

  // --- Fiches de la tête -----------------------------------------------------------------------
  const openSheet = (field: HeadSheet["field"]) => {
    setSheetError(null);
    setSheet((previous) => ({ field, open: true, seq: (previous?.seq ?? 0) + 1 }));
  };
  const closeSheet = () => setSheet((previous) => (previous ? { ...previous, open: false } : null));
  const content = session.content;

  const submitSheet = (raw: string) => {
    if (!sheet) return;
    switch (sheet.field) {
      case "title": {
        const title = raw.trim().replace(/\s+/g, " ").slice(0, SESSION_TITLE_MAX);
        if (!title) return setSheetError("Écris un nom.");
        if (title !== session.title) rename(title);
        break;
      }
      case "sport": {
        const choice = sportChoice(raw);
        if (!choice) return setSheetError("Écris le nom d'un sport.");
        if (choice.sport !== content.sport || choice.sportName !== content.sportName) {
          setContent((current) => withSport(current, choice.sport, choice.sportName));
        }
        // Un sport écrit à la main : Coory le proposera la prochaine fois.
        if (choice.sport === "other" && choice.sportName) learn(choice.sportName, "sport", true);
        break;
      }
      case "division": {
        const division = isDivision(raw) ? raw : null;
        if (division !== (content.hyroxDivision ?? null)) {
          setContent((current) => withDivision(current, division));
        }
        break;
      }
      case "duration": {
        if (raw === "auto") {
          setSession((current) => ({ ...current, durationManual: undefined }));
          break;
        }
        const seconds = parseDurationInput(raw);
        if (seconds === null) {
          return setSheetError("Durée non comprise : écris par exemple 50 ou 1 h 30.");
        }
        const minutes = Math.round(seconds / 60);
        if (minutes < DURATION_MIN || minutes > DURATION_MAX) {
          return setSheetError(`Entre ${DURATION_MIN} et ${DURATION_MAX} min.`);
        }
        setSession((current) => ({ ...current, durationMinutes: minutes, durationManual: true }));
        break;
      }
    }
    closeSheet();
  };

  // --- Menu « ⋯ » de la séance -----------------------------------------------------------------
  const template = meta.sessionTemplate ?? null;
  // Modèle de séance : la copie part de ce qui est écrit (enregistré d'abord), puis s'ouvre.
  const duplicateModel = (id: string) =>
    startTransition(async () => {
      if (!(await flush())) return toast("Enregistre d'abord le modèle, puis réessaie.");
      const result = await duplicateTemplate(organizationId, "session", id);
      if (!result.ok) return toast(result.message);
      toast("Modèle dupliqué : renomme-le pour en faire une variante.");
      leave(`${meta.base}/modeles/${result.templateId}`);
    });
  const templateItems = template
    ? [
        { label: "Dupliquer le modèle", icon: Copy, onSelect: () => duplicateModel(template.id) },
        {
          label: "Supprimer le modèle",
          icon: Trash2,
          destructive: true,
          onSelect: () => setDialog("delete"),
        },
      ]
    : null;
  const sessionItems = [
    {
      label: "Enregistrer comme modèle",
      icon: LayoutTemplate,
      highlighted: true,
      onSelect: () => setDialog("template"),
    },
    {
      label: "Dupliquer la séance",
      icon: Copy,
      onSelect: () => {
        let created: string | null = null;
        update((current) => {
          const result = duplicateSession(current, meta.weekIndex, meta.sessionKey);
          created = result.key;
          return result.plan;
        });
        // Semaine pleine (14 séances, D-164) : rien n'est copié (revue MVP, C12).
        if (!created) return toast("14 séances au plus par semaine.");
        toast("Séance dupliquée.");
        if (embedded) return embedded.onOpen(created);
        // La copie s'ouvre avec les mêmes retours (fiche du sportif ou éditeur), B16.
        leave(sessionHref(meta, created, meta.returnTo?.href ?? null));
      },
    },
    {
      label: "Supprimer la séance",
      icon: Trash2,
      destructive: true,
      onSelect: () => setDialog("delete"),
    },
  ];

  const menu = (phone: boolean) => (
    <MoreMenu
      label="Plus d'actions sur la séance"
      title={session.title}
      width={250}
      items={[
        ...(phone
          ? [{ label: "Renommer la séance", icon: PenLine, onSelect: () => openSheet("title") }]
          : []),
        { label: "Corriger la durée", icon: Clock, onSelect: () => openSheet("duration") },
        ...(templateItems ?? sessionItems),
      ]}
    />
  );

  // Dans l'agenda : le menu, puis « Fermer la séance » sous sa semaine (maquette editorIn, closable).
  const closeButton = embedded?.closable ? (
    <button
      type="button"
      onClick={embedded.onClose}
      aria-label="Fermer la séance"
      className="grid size-8 shrink-0 place-items-center rounded-[9px] text-muted transition-[background-color,color,scale] duration-150 hover:bg-surface-2 hover:text-text active:scale-[0.95]"
    >
      <X aria-hidden size={16} strokeWidth={2} />
    </button>
  ) : null;
  const embeddedActions =
    readOnly && !closeButton ? undefined : (
      <>
        {readOnly ? null : menu(false)}
        {closeButton}
      </>
    );

  // Une seule tête pour les deux écrans : sur téléphone, « Terminer » et le menu (avec « Renommer »)
  // à côté du nom, et l'état de l'enregistrement dessous ; sur ordinateur, le menu seul (« Terminer »
  // est dans l'en-tête de la page).
  const head = (
    <SessionHead
      title={session.title}
      content={content}
      durationMinutes={session.durationMinutes}
      readOnly={readOnly}
      onRename={rename}
      onEdit={openSheet}
      status={embedded ? undefined : <SaveState quietWhenSaved className="lg:hidden" />}
      actions={
        embedded ? (
          embeddedActions
        ) : readOnly ? undefined : (
          <>
            <span className="flex items-center gap-1.5 lg:hidden">
              {/* « Terminer » aussi sur téléphone (24/11/2026) : enregistre et revient au programme,
                  sur la semaine de la séance (ou à la fiche du sportif d'où l'on vient). */}
              <button
                type="button"
                disabled={leaving}
                onClick={() => leave(backHref)}
                className="inline-flex h-11 items-center rounded-[12px] bg-cta px-4 text-[14px] font-semibold whitespace-nowrap text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.97] disabled:opacity-60"
              >
                Terminer
              </button>
              {menu(true)}
            </span>
            <span className="max-lg:hidden">{menu(false)}</span>
          </>
        )
      }
    />
  );

  const editor = (
    <BlocksEditor
      // Une autre séance ouverte dans l'agenda : l'éditeur repart à neuf (texte en cours, ajout dans…).
      key={meta.sessionKey}
      content={content}
      onChange={(next) => setSession((current) => ({ ...current, content: next }))}
      athlete={meta.athlete}
      aims={plan.aimDefaults}
      readOnly={readOnly}
      library={meta.library}
      sessionTitle={session.title}
      learned={learned}
      onLearn={learn}
      head={head}
      templates={templatePicks}
      onTemplate={applyTemplate}
    />
  );

  const sheets = (
    <>
      <FieldSheet
        open={sheet?.open ?? false}
        spec={sheet ? headSpec(sheet.field, session, learnedSports) : null}
        formKey={sheet ? String(sheet.seq) : ""}
        error={sheetError}
        onMode={() => undefined}
        onSubmit={submitSheet}
        onClose={closeSheet}
      />
      <TextSheet
        open={dialog === "template"}
        onClose={() => setDialog(null)}
        title="Enregistrer comme modèle"
        label="Nom du modèle"
        initial={session.title}
        confirmLabel="Enregistrer le modèle"
        hint="Le modèle garde le contenu de la séance, sans jour ni rendez-vous. Le modifier ensuite ne change pas cette séance."
        pending={pending}
        onConfirm={(title) =>
          startTransition(async () => {
            const result = await saveSessionAsTemplate(organizationId, session, title);
            setDialog(null);
            toast(result.ok ? "Modèle enregistré dans Mes modèles." : result.message);
          })
        }
      />
      {template ? (
        <ConfirmDialog
          open={dialog === "delete"}
          onClose={() => setDialog(null)}
          title="Supprimer ce modèle ?"
          confirmLabel="Supprimer"
          icon={Trash2}
          pending={pending}
          onConfirm={() =>
            startTransition(async () => {
              const result = await archiveTemplate(organizationId, "session", template.id);
              setDialog(null);
              if (!result.ok) return toast(result.message);
              toast(`Modèle « ${session.title} » supprimé.`);
              leave(backHref);
            })
          }
        >
          Il ne sera plus proposé. Les séances déjà copiées dans des programmes ne changent pas.
        </ConfirmDialog>
      ) : null}
      <ConfirmDialog
        open={dialog === "delete" && !template}
        onClose={() => setDialog(null)}
        title="Supprimer cette séance ?"
        confirmLabel="Supprimer"
        icon={Trash2}
        pending={pending}
        onConfirm={() => {
          update((current) => removeSession(current, meta.weekIndex, meta.sessionKey));
          setDialog(null);
          toast("Séance supprimée du brouillon.");
          if (embedded) return embedded.onClose();
          // Venu de la fiche, on y revient (B16) ; sinon l'éditeur, sur la semaine.
          leave(
            meta.returnTo?.href ??
              `${meta.base}/${meta.programId}?semaine=${meta.weekIndex}${
                meta.editorReturn ? `&retour=${encodeURIComponent(meta.editorReturn)}` : ""
              }`,
          );
        }}
      >
        « {session.title} » sort du brouillon de la semaine {meta.weekIndex}.
      </ConfirmDialog>
    </>
  );

  // Dans l'agenda : la séance seule, le cadre est celui de l'agenda.
  if (embedded) {
    return (
      <div className="min-w-0">
        {editor}
        {sheets}
      </div>
    );
  }

  return (
    <>
      {/* Téléphone : « ← Semaine 2 » dans la barre du haut (maquette 4b). */}
      <MobileBarTitle>
        <button type="button" onClick={() => leave(backHref)} className={barBackClass}>
          <ArrowLeft aria-hidden {...barBackIcon} className="shrink-0" />
          <span className="truncate">{meta.returnTo?.label ?? `Semaine ${meta.weekIndex}`}</span>
        </button>
      </MobileBarTitle>

      {/* Téléphone : la séance à même la page. Ordinateur : une carte, la bibliothèque à droite. */}
      <section className="min-w-0 lg:rounded-[20px] lg:bg-surface lg:px-6 lg:py-5">
        {editor}
      </section>

      {sheets}
      {leaveDialog}
    </>
  );
}

// En-tête (ordinateur) : « Enregistré » puis « Terminer », qui enregistre et revient au programme.
export function SessionHeaderActions({ href }: { href: string }) {
  const { leave, pending, dialog } = useSafeLeave();
  return (
    <span className="flex items-center gap-2.5 max-lg:hidden">
      <SaveState />
      {dialog}
      <button
        type="button"
        disabled={pending}
        onClick={() => leave(href)}
        className="inline-flex h-8 items-center rounded-[9px] bg-cta px-3.5 text-[12.5px] font-semibold whitespace-nowrap text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.97] disabled:opacity-60"
      >
        Terminer
      </button>
    </span>
  );
}
