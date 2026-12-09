"use client";

import { Library } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import { dlgPrimaryButtonClass } from "@/components/ui/dialog-styles";
import { DialogFooter, Sheet } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import {
  duplicateBlock,
  findBlock,
  insertBlocks,
  locate,
  moveBlock,
  moveDown,
  moveUp,
  removeBlock,
  replaceBlock,
  supersetWithNext,
  toggleSkipLastRest,
  ungroup,
  unwrap,
  updateBlock,
  wrapInRepeat,
  type EditResult,
  type Owner,
} from "@/domain/training/blocks/edit";
import { makeInsert, type InsertKind, type PickedExercise } from "@/domain/training/blocks/factory";
import {
  applyField,
  fieldSpec,
  type FieldContext,
  type FieldKey,
  type FieldSpec,
} from "@/domain/training/blocks/fields";
import type { AthleteValues } from "@/domain/training/blocks/hints";
import { libraryAction, type LibraryContext } from "@/domain/training/blocks/library";
import type { LearnedWord } from "@/domain/training/blocks/parse";
import type { Block, SessionContentV3 } from "@/domain/training/blocks/schema";
import type { AimDefaults } from "@/domain/training/program-plan";
import type { LibraryChoice } from "@/features/programs/library-choices";

import { BlockMenu, blockMenuEntries, blockTitle, type BlockAction } from "./block-menu";
import { BlockList, type RowContext } from "./block-rows";
import { ExercisePickerSheet } from "./exercise-picker";
import { FieldSheet } from "./field-sheet";
import { LibraryPanel, type TemplatePick } from "./library-panel";
import { useBlockDrag, type DropTarget } from "./use-block-drag";
import { useLibraryDrop } from "./use-library-drop";
import { WriterBar, type WriterMode } from "./writer-bar";

// L'éditeur d'une séance en blocs (tranches 2 et 3) : la liste des blocs, la barre d'écriture
// dessous, la bibliothèque (colonne à droite sur ordinateur, feuille « Ajouter à la séance » sur
// téléphone), les fiches (une valeur, une note, le choix des exercices) et le menu « ⋯ » d'un bloc.
// Il ne garde que l'état de l'édition : le contenu vient de la page, chaque changement repart par
// `onChange` (la page enregistre). Un bloc se déplace par sa poignée ⋮⋮ (glisser, ou ↑ et ↓) ; un
// élément de la bibliothèque se glisse à l'endroit voulu.

const ROUND_FORMATS = new Set(["superset", "circuit", "emom", "amrap", "fortime"]);

export type BlocksEditorProps = {
  content: SessionContentV3;
  onChange: (next: SessionContentV3) => void;
  athlete: AthleteValues | null;
  aims: AimDefaults;
  readOnly: boolean;
  library: LibraryChoice[];
  sessionTitle: string;
  // « Coory le retient » : les mots appris de l'organisation, et la réponse à une question
  // (`quiet` : sans notification, pour « Créer l'exercice »).
  learned: LearnedWord[];
  onLearn: (name: string, kind: LearnedWord["kind"], quiet?: boolean) => void;
  // La tête de la séance (nom, discipline, totaux), au-dessus des blocs, à gauche de la bibliothèque.
  head?: ReactNode;
  // Bibliothèque, onglet « Modèles » : la page applique le modèle (nom, contenu, modèle d'origine).
  templates?: TemplatePick[];
  onTemplate?: (id: string) => void;
};

// La fiche ouverte : une valeur d'un bloc, ou la note à ajouter.
type Editing = {
  target: { id: string; field: FieldKey } | "note";
  mode?: string;
  open: boolean;
  // Chaque ouverture repart de la valeur du bloc.
  seq: number;
};

// Le sélecteur d'exercices : pour un ajout (un ou plusieurs) ou pour renommer un exercice.
type Picking = { purpose: "insert"; kind: InsertKind } | { purpose: "rename"; id: string };

const NOTE_SPEC: FieldSpec = {
  title: "Note",
  sub: "Une consigne, un WOD, un conseil : écrite et imprimée telle quelle.",
  input: "textarea",
  value: "",
  placeholder: "Écris ta note",
  presets: [],
};

// Combien d'exercices choisir avant de valider, et le bouton qui valide.
const PICK_RULES: Partial<Record<InsertKind, { title: string; minimum: number; verb: string }>> = {
  exercise: { title: "Ajouter des exercices", minimum: 1, verb: "Ajouter" },
  superset: { title: "Créer un superset", minimum: 2, verb: "Créer le superset" },
  triset: { title: "Créer un triset", minimum: 3, verb: "Créer le triset" },
  circuit: { title: "Créer un circuit", minimum: 1, verb: "Créer le circuit" },
  emom: { title: "Créer un EMOM", minimum: 1, verb: "Créer l'EMOM" },
  amrap: { title: "Créer un AMRAP", minimum: 1, verb: "Créer l'AMRAP" },
  fortime: { title: "Créer un For time", minimum: 1, verb: "Créer le For time" },
};

// Ce que dit la notification après une action du menu (avec « Annuler »).
const DONE: Partial<Record<BlockAction, string>> = {
  duplicate: "Bloc dupliqué.",
  repeat: "Bloc mis dans une répétition.",
  superset: "Superset créé.",
  ungroup: "Bloc défait.",
  remove: "Bloc supprimé.",
};

export function BlocksEditor({
  content,
  onChange,
  athlete,
  aims,
  readOnly,
  library,
  learned,
  onLearn,
  head,
  templates,
  onTemplate,
}: BlocksEditorProps) {
  const toast = useToast();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; open: boolean } | null>(null);
  // Téléphone : la feuille « Ajouter à la séance ».
  const [adding, setAdding] = useState(false);
  // Où va un ajout : l'endroit où l'on a lâché un élément de la bibliothèque (le temps de choisir
  // ses exercices ou d'écrire sa note), sinon la fin du groupe choisi, sinon la fin de la séance.
  const dropAt = useRef<DropTarget | null>(null);
  const [picking, setPicking] = useState<(Picking & { open: boolean }) | null>(null);
  const [intoId, setIntoId] = useState<string | null>(null);
  // La barre d'écriture : son texte, et le texte libre qu'elle réécrit (« Ranger en blocs »).
  const [writing, setWriting] = useState("");
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const [focusSeq, setFocusSeq] = useState(0);
  const libraryNames = useMemo(
    () => library.map((choice) => ({ id: choice.id, name: choice.name })),
    [library],
  );

  const items = content.items;
  // Les ajouts vont dans ce groupe tant qu'il existe.
  const intoGroup = intoId ? findBlock(items, intoId) : null;
  const into = intoGroup?.t === "group" ? intoGroup : null;

  // Le contexte d'un bloc : sa séance, et s'il compte en tours (dans un superset, un circuit…).
  const contextOf = (id: string): FieldContext => {
    const parent = locate(items, id)?.parent ?? null;
    return {
      sport: content.sport,
      inRounds: parent !== null && ROUND_FORMATS.has(parent.format),
      athlete,
      ...(content.hyroxDivision ? { hyroxDivision: content.hyroxDivision } : {}),
    };
  };

  // --- Valeur d'un bloc et note ------------------------------------------------------------------
  const target = editing && editing.target !== "note" ? editing.target : null;
  const block = target ? findBlock(items, target.id) : null;
  const fieldCtx = target ? contextOf(target.id) : null;
  const spec =
    editing?.target === "note"
      ? NOTE_SPEC
      : block && target && fieldCtx
        ? fieldSpec(block, target.field, fieldCtx, editing?.mode)
        : null;

  const openSheet = (next: Editing["target"]) => {
    setError(null);
    setEditing((previous) => ({ target: next, open: true, seq: (previous?.seq ?? 0) + 1 }));
  };
  const closeSheet = () => {
    dropAt.current = null;
    setEditing((previous) => (previous ? { ...previous, open: false } : null));
  };
  const chooseMode = (mode: string) => {
    setError(null);
    setEditing((previous) => (previous ? { ...previous, mode } : null));
  };

  // --- Écrire le contenu ---------------------------------------------------------------------------
  const write = (next: Block[]) => onChange({ ...content, items: next });
  // Une opération de la séance : son erreur (plafond) en notification ; sinon le nouveau contenu,
  // et « Annuler » rend celui d'avant.
  const run = (result: EditResult, done?: string) => {
    if (result.error) {
      toast(result.error);
      return false;
    }
    if (!result.changed) return false;
    const before = content;
    write(result.items);
    if (done) toast(done, { action: { label: "Annuler", onClick: () => onChange(before) } });
    return true;
  };
  const destination = (): DropTarget =>
    dropAt.current ??
    (into ? { owner: into.id, index: into.items.length } : { owner: null, index: items.length });
  const destinationTitle = (target: DropTarget) => {
    const owner = target.owner ? findBlock(items, target.owner) : null;
    return owner ? blockTitle(owner, content.sport) : null;
  };
  // Ajouter là où vont les ajouts ; `done` : la notification (avec « Annuler »).
  const insert = (blocks: Block[], done?: string) => {
    const target = destination();
    dropAt.current = null;
    return run(insertBlocks(items, target.owner, target.index, blocks), done);
  };
  const insertCtx = {
    sport: content.sport,
    ...(content.sportName ? { sportName: content.sportName } : {}),
    aims,
  };

  const submit = (raw: string) => {
    if (editing?.target === "note") {
      const blocks = makeInsert("text", insertCtx, [], raw);
      if (blocks.length === 0) {
        setError("Écris au moins une ligne.");
        return;
      }
      insert(blocks);
      closeSheet();
      return;
    }
    if (!block || !target || !fieldCtx || !spec) return;
    const result = applyField(block, target.field, spec.mode, raw, fieldCtx);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    write(updateBlock(items, block.id, () => result.block));
    closeSheet();
  };

  // --- Exercices -----------------------------------------------------------------------------------
  const pickRule = picking?.purpose === "insert" ? PICK_RULES[picking.kind] : undefined;
  const closePicker = () => {
    dropAt.current = null;
    setPicking((previous) => (previous ? { ...previous, open: false } : null));
  };
  const picked = (chosen: PickedExercise[]) => {
    if (!picking) return;
    if (picking.purpose === "insert") {
      const blocks = makeInsert(picking.kind, insertCtx, chosen);
      const group = blocks[0];
      const target = destination();
      const inside = destinationTitle(target);
      const name = group ? blockTitle(group, content.sport) : "";
      const done = `${name} ajouté${inside ? ` dans « ${inside} »` : ""}.`;
      // Un superset, un circuit, un EMOM… : les ajouts suivants vont dedans.
      if (insert(blocks, done) && group?.t === "group" && ROUND_FORMATS.has(group.format)) {
        setIntoId(group.id);
      }
    } else if (chosen[0]) {
      const choice = chosen[0];
      write(
        updateBlock(items, picking.id, (current) => {
          if (current.t !== "exercise") return current;
          const renamed = { ...current, name: choice.name.slice(0, 80) };
          if (choice.exerciseId) return { ...renamed, exerciseId: choice.exerciseId };
          delete renamed.exerciseId;
          return renamed;
        }),
      );
    }
    closePicker();
  };

  // --- Menu « ⋯ » ------------------------------------------------------------------------------------
  const menuBlock = menu ? findBlock(items, menu.id) : null;
  const act = (action: BlockAction) => {
    if (!menu) return;
    const id = menu.id;
    const done = DONE[action];
    switch (action) {
      case "refix": {
        const found = findBlock(items, id);
        if (found?.t !== "text") return;
        setIntoId(null);
        setReplaceId(id);
        setWriting(found.lines.join("\n"));
        setFocusSeq((seq) => seq + 1);
        return;
      }
      case "duplicate":
        return run(duplicateBlock(items, id), done);
      case "repeat":
        return run(wrapInRepeat(items, id), done);
      case "superset":
        return run(supersetWithNext(items, id), done);
      case "ungroup":
        if (intoId === id) setIntoId(null);
        return run(ungroup(items, id), done);
      case "remove":
        if (intoId === id) setIntoId(null);
        if (replaceId === id) setReplaceId(null);
        return run(removeBlock(items, id), done);
      case "unwrap":
        return run(unwrap(items, id));
      case "up":
        return run(moveUp(items, id));
      case "down":
        return run(moveDown(items, id));
      case "skipLast":
        return run(toggleSkipLastRest(items, id));
      case "tempo":
        return openSheet({ id, field: "tempo" });
      case "note":
        return openSheet({ id, field: "note" });
    }
  };

  // --- Glisser et clavier ------------------------------------------------------------------------
  const listRef = useRef<HTMLDivElement>(null);
  const moveTo = useCallback(
    (id: string, owner: Owner, index: number) => {
      const from = locate(content.items, id);
      const wasInside = from?.parent ?? null;
      const result = moveBlock(content.items, id, owner, index);
      if (result.error) return toast(result.error);
      if (!result.changed) return;
      const before = content;
      onChange({ ...content, items: result.items });
      const message =
        owner !== null && wasInside === null
          ? "Bloc mis dans la répétition."
          : owner === null && wasInside !== null
            ? "Bloc sorti de la répétition."
            : "Bloc déplacé.";
      toast(message, { action: { label: "Annuler", onClick: () => onChange(before) } });
    },
    [content, onChange, toast],
  );
  const step = useCallback(
    (id: string, direction: -1 | 1) => {
      const result = (direction < 0 ? moveUp : moveDown)(content.items, id);
      if (!result.changed) return false;
      onChange({ ...content, items: result.items });
      return true;
    },
    [content, onChange],
  );
  const drag = useBlockDrag({ root: listRef, content, onMove: moveTo, onStep: step });

  // --- Rendu -------------------------------------------------------------------------------------
  const rowContext: RowContext = {
    sport: content.sport,
    athlete,
    ...(content.hyroxDivision ? { hyroxDivision: content.hyroxDivision } : {}),
    inRepeat: false,
    inRounds: false,
    level: 0,
    readOnly,
    onEdit: (id, field) => openSheet({ id, field }),
    onMenu: (id) => setMenu({ id, open: true }),
    onRename: (id) => setPicking({ purpose: "rename", id, open: true }),
    into: into?.id ?? null,
    onInto: (id) => {
      // Choisir un groupe quitte « Ranger en blocs ».
      if (replaceId) {
        setReplaceId(null);
        setWriting("");
      }
      const next = intoId === id ? null : id;
      setIntoId(next);
      // Téléphone : « Ajouter dans ce bloc » ouvre aussitôt la bibliothèque.
      if (next && !window.matchMedia("(min-width: 1024px)").matches) setAdding(true);
    },
    grip: drag.gripProps,
  };
  const where = into ? `Dans « ${blockTitle(into, content.sport)} »` : undefined;

  // --- Bibliothèque --------------------------------------------------------------------------------
  const libraryContext: LibraryContext = useMemo(
    () => ({
      sport: content.sport,
      ...(content.sportName ? { sportName: content.sportName } : {}),
      aims,
      learned,
      exercises: library,
    }),
    [content.sport, content.sportName, aims, learned, library],
  );
  // Toucher (ou lâcher, avec `at`) un élément : une étape, une station, un exercice s'ajoutent ; un
  // format ouvre le choix de ses exercices ; le texte libre ouvre sa fiche.
  const fromLibrary = (key: string, at?: DropTarget) => {
    const created = key.startsWith("new:") ? key.slice(4).trim() : null;
    const target = at ?? destination();
    const owner = target.owner ? findBlock(items, target.owner) : null;
    const action = libraryAction(created ? `ex:${created}` : key, {
      ...insertCtx,
      inGroup: owner?.t === "group" ? owner.format : null,
      exercises: library,
    });
    if (action.kind === "text" || action.kind === "pick") {
      dropAt.current = at ?? null;
      setAdding(false);
      if (action.kind === "text") openSheet("note");
      else setPicking({ purpose: "insert", kind: action.insert, open: true });
      return;
    }
    const first = action.blocks[0];
    if (!first) return;
    if (created) onLearn(created, "exercise", true);
    const inside = destinationTitle(target);
    dropAt.current = at ?? null;
    const done = `${blockTitle(first, content.sport)} ajouté${inside ? ` dans « ${inside} »` : ""}.`;
    // Téléphone : la feuille se ferme, sauf dans un superset ou un circuit (on en ajoute plusieurs).
    if (insert(action.blocks, done) && !(owner?.t === "group" && ROUND_FORMATS.has(owner.format))) {
      setAdding(false);
    }
  };
  const dropZone = useLibraryDrop({
    root: listRef,
    items,
    onDrop: (key, at) => fromLibrary(key, at),
  });

  // --- Barre d'écriture ----------------------------------------------------------------------------
  const replacing = replaceId && findBlock(items, replaceId)?.t === "text" ? replaceId : null;
  const writerMode: WriterMode = replacing
    ? { kind: "replace" }
    : {
        kind: "add",
        into: into ? { title: blockTitle(into, content.sport), format: into.format } : null,
      };
  const leaveWriter = () => {
    if (replacing) {
      setReplaceId(null);
      setWriting("");
    } else setIntoId(null);
  };
  const written = (blocks: Block[], free: number) => {
    if (replacing) {
      if (run(replaceBlock(items, replacing, blocks), "Texte libre rangé en blocs.")) {
        setReplaceId(null);
        setWriting("");
      }
      return;
    }
    const first = blocks[0]!;
    const message =
      blocks.length === 1
        ? `${blockTitle(first, content.sport)} ajouté${where ? ` dans « ${blockTitle(into!, content.sport)} »` : ""}.`
        : `${blocks.length} blocs ajoutés${free > 0 ? `, dont ${free} en texte libre` : ""}.`;
    const owner = into?.id ?? null;
    const at = into ? into.items.length : items.length;
    if (run(insertBlocks(items, owner, at, blocks), message)) setWriting("");
  };

  // Maquette v18 : les modèles ne sont plus dans la séance vide, mais dans la bibliothèque.
  const emptyHint = (where: string) =>
    `Séance vide. Ajoute des blocs un par un depuis la bibliothèque, ou écris la séance en mots simples. Pour partir d'un modèle : ${where}.`;
  const main = (
    <div {...(readOnly ? {} : dropZone)} className="flex min-w-0 flex-1 flex-col gap-3.5">
      {head}
      <div className="@container flex min-w-0 flex-col gap-3">
        {items.length === 0 ? (
          <p className="rounded-[14px] border border-dashed border-line-2 px-4 py-4 text-[13.5px] leading-[1.5] text-pretty text-text-2">
            {templates ? (
              <>
                <span className="lg:hidden">
                  {emptyHint("« Ajouter depuis la bibliothèque », onglet « Modèles »")}
                </span>
                <span className="max-lg:hidden">{emptyHint("à droite, onglet « Modèles »")}</span>
              </>
            ) : (
              "Séance vide. Ajoute des blocs un par un depuis la bibliothèque, ou écris la séance en mots simples."
            )}
          </p>
        ) : (
          <div ref={listRef} className="min-w-0">
            <BlockList items={items} ctx={rowContext} />
          </div>
        )}
        <p aria-live="polite" className="sr-only">
          {drag.announcement}
        </p>

        {readOnly ? null : (
          <WriterBar
            content={content}
            text={writing}
            onText={setWriting}
            mode={writerMode}
            onLeave={leaveWriter}
            learned={learned}
            library={libraryNames}
            onLearn={onLearn}
            onSubmit={written}
            focusSeq={focusSeq}
          />
        )}

        {readOnly ? null : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-[13px] bg-chip text-[14px] font-semibold text-text transition-[background-color,scale] duration-150 hover:bg-surface-2 active:scale-[0.98] lg:hidden"
          >
            <Library aria-hidden size={17} strokeWidth={2} />
            Ajouter depuis la bibliothèque
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-6 lg:flex-row lg:items-start">
      {main}
      {readOnly ? null : (
        <aside
          aria-label="Bibliothèque"
          className="w-[300px] shrink-0 border-l border-line pl-5 max-lg:hidden lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain"
        >
          <LibraryPanel
            context={libraryContext}
            onPick={(key) => fromLibrary(key)}
            into={
              into
                ? { title: blockTitle(into, content.sport), onLeave: () => setIntoId(null) }
                : null
            }
            draggable
            tip={
              <p className="px-2.5 text-[12px] leading-[1.45] text-muted">
                Touche pour ajouter à la fin, ou glisse à l&apos;endroit voulu dans la séance.
              </p>
            }
            {...(templates ? { templates } : {})}
            {...(onTemplate ? { onTemplate } : {})}
          />
        </aside>
      )}

      <FieldSheet
        open={editing?.open ?? false}
        spec={spec}
        formKey={editing ? `${editing.seq}:${editing.mode ?? ""}` : ""}
        error={error}
        onMode={chooseMode}
        onSubmit={submit}
        onClose={closeSheet}
      />
      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title={into ? `Ajouter dans « ${blockTitle(into, content.sport)} »` : "Ajouter à la séance"}
        tall
        {...(into
          ? {
              footer: (
                <DialogFooter
                  primary={
                    <button
                      type="button"
                      onClick={() => setAdding(false)}
                      className={dlgPrimaryButtonClass}
                    >
                      Terminé
                    </button>
                  }
                />
              ),
            }
          : {})}
      >
        <LibraryPanel
          context={libraryContext}
          onPick={(key) => fromLibrary(key)}
          {...(templates ? { templates } : {})}
          {...(onTemplate
            ? {
                onTemplate: (id: string) => {
                  setAdding(false);
                  onTemplate(id);
                },
              }
            : {})}
        />
      </Sheet>
      <ExercisePickerSheet
        open={picking?.open ?? false}
        onClose={closePicker}
        title={picking?.purpose === "rename" ? "Changer d'exercice" : (pickRule?.title ?? "")}
        {...(picking?.purpose === "insert" && pickRule
          ? {
              subtitle:
                pickRule.minimum >= 2
                  ? `Choisis ${pickRule.minimum} exercices ou plus, dans l'ordre où ils s'enchaînent.`
                  : "Choisis un ou plusieurs exercices, dans l'ordre.",
            }
          : {})}
        library={library}
        multiple={picking?.purpose === "insert"}
        minimum={pickRule?.minimum ?? 1}
        submitLabel={(count) =>
          count >= (pickRule?.minimum ?? 1)
            ? `${pickRule?.verb ?? "Ajouter"} (${count})`
            : (pickRule?.verb ?? "Ajouter")
        }
        onPick={picked}
      />
      <BlockMenu
        open={menu?.open ?? false}
        onClose={() => setMenu((previous) => (previous ? { ...previous, open: false } : null))}
        title={menuBlock ? blockTitle(menuBlock, content.sport) : ""}
        entries={menu ? blockMenuEntries(items, menu.id) : []}
        onAction={act}
      />
    </div>
  );
}
