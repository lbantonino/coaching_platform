"use client";

import {
  AlignLeft,
  ChevronDown,
  CornerDownRight,
  Ellipsis,
  GripVertical,
  Link2,
  Plus,
  Repeat,
  RotateCw,
  Timer,
  type LucideIcon,
} from "lucide-react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";

import {
  blockColumns,
  groupExtraColumns,
  type FieldColumn,
  type FieldKey,
} from "@/domain/training/blocks/fields";
import {
  repeatEstimateText,
  stepEstimateText,
  type AthleteValues,
} from "@/domain/training/blocks/hints";
import type {
  Block,
  Exercise,
  Group,
  Sport,
  Step,
  TextBlock3,
} from "@/domain/training/blocks/schema";
import {
  exerciseText,
  formatDuration,
  groupText,
  stepName,
  stepTag,
  stepText,
  type TextContext,
} from "@/domain/training/blocks/text";
import type { HyroxDivision } from "@/domain/training/session-ids";

// Les lignes de l'éditeur en blocs (maquette v12-v18 : stepHtml, groupHtml, noteHtml) : une ligne
// par étape façon Garmin, barre de couleur à gauche, le nom puis chaque valeur avec son mot en petit
// au-dessus (« DURÉE 20 min », « ALLURE 4:00 /km »). Une valeur touchée ouvre sa fiche. Sur téléphone
// (conteneur étroit), le nom puis les valeurs dessous ; sur ordinateur, une seule ligne.

export type RowContext = {
  sport: Sport;
  athlete: AthleteValues | null;
  hyroxDivision?: HyroxDivision;
  // Dans une répétition : pas d'estimation par étape (son total est à côté de « × 8 »).
  inRepeat: boolean;
  // Dans un superset, un circuit, un EMOM… : les séries sont les tours du groupe.
  inRounds: boolean;
  // Nombre de groupes au-dessus (0 = la séance).
  level: number;
  readOnly: boolean;
  onEdit: (id: string, field: FieldKey) => void;
  // Menu « ⋯ » d'un bloc.
  onMenu?: (id: string) => void;
  // Nom d'un exercice touché : le sélecteur de la Bibliothèque (sinon la fiche « Exercice »).
  onRename?: (id: string) => void;
  // Le groupe où vont les ajouts (« Les ajouts vont ici »), et le bouton qui y entre ou en sort.
  into?: string | null;
  onInto?: (id: string) => void;
  // La poignée ⋮⋮ : glisser au pointeur, ↑ et ↓ au clavier (use-block-drag).
  grip?: (id: string) => {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
};

const ROUND_FORMATS = new Set<Group["format"]>(["superset", "circuit", "emom", "amrap", "fortime"]);

// --- Couleurs ------------------------------------------------------------------------------------
// Barre d'une étape : bleu course, rouge musculation, jaune station Hyrox, gris autre sport et
// récupération ; échauffement et retour au calme plus pâles.
const stepSport = (step: Step, ctx: RowContext): Sport =>
  step.sport ?? (ctx.sport === "hyrox" && !step.station ? "running" : ctx.sport);
const isResting = (step: Step) => step.role === "recovery" || step.role === "rest";
const isSoft = (step: Step) => step.role === "warmup" || step.role === "cooldown";

function stepBar(step: Step, ctx: RowContext): string {
  if (isResting(step)) return "bg-line-2";
  if (step.station) return "bg-hyrox-fill";
  const running = ["running", "walking"].includes(stepSport(step, ctx));
  if (running) {
    return isSoft(step) ? "bg-[color-mix(in_srgb,var(--run-fill)_42%,transparent)]" : "bg-run-fill";
  }
  return isSoft(step) ? "bg-[color-mix(in_srgb,var(--faint)_50%,transparent)]" : "bg-faint";
}

// Barre d'un groupe : la couleur de la discipline de la séance (running bleu, musculation rouge,
// Hyrox jaune, autres gris).
function disciplineBar(sport: Sport): { bar: string; icon: string } {
  if (sport === "running" || sport === "walking")
    return { bar: "bg-run-fill", icon: "text-run-fill" };
  if (sport === "strength") return { bar: "bg-strength-fill", icon: "text-strength-fill" };
  if (sport === "hyrox") return { bar: "bg-hyrox-fill", icon: "text-hyrox-fill" };
  return { bar: "bg-faint", icon: "text-faint" };
}

// Fond d'une ligne : il tranche sur celui de son groupe (gris clair dans un groupe gris, et
// inversement dans un groupe imbriqué).
const rowSurface = (level: number) =>
  level >= 2 && level % 2 === 0
    ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]"
    : level >= 1
      ? "bg-surface shadow-[inset_0_0_0_1px_var(--line)]"
      : "bg-surface shadow-[inset_0_0_0_1px_var(--line-2)]";
const groupSurface = (level: number) => (level % 2 === 0 ? "bg-surface-2" : "bg-surface");

// Largeur du nom sur ordinateur : 172 px, 166 dans un groupe, 140 dans un groupe imbriqué.
const nameWidth = (level: number) =>
  level === 0 ? "@lg:w-[172px]" : level === 1 ? "@lg:w-[166px]" : "@lg:w-[140px]";

// --- Pièces communes -----------------------------------------------------------------------------
// Une valeur : son mot en petites capitales au-dessus, la valeur dessous (et l'indice en gris :
// « 129–142 bpm », « ≈ 70 kg »). Modifiable, c'est un champ blanc même au repos (règle du 29/11 : sur
// téléphone, il n'y a pas de survol) ; touchée, elle ouvre sa fiche.
export function ValueField({
  label,
  value,
  hint,
  placeholder = "ajouter",
  onEdit,
  readOnly,
  wide = true,
}: {
  label: string;
  value: string | null;
  hint?: string;
  placeholder?: string;
  onEdit: () => void;
  readOnly: boolean;
  wide?: boolean;
}) {
  const content = (
    <>
      <span className="text-[10.5px] leading-[1.3] font-semibold tracking-[0.07em] whitespace-nowrap text-faint uppercase">
        {label}
      </span>
      <span className="text-[15px] leading-[1.35] font-medium text-text tabular-nums @lg:whitespace-nowrap">
        {value ?? <span className="font-normal text-faint">{placeholder}</span>}
        {value && hint ? <span className="ml-[5px] font-normal text-muted">{hint}</span> : null}
      </span>
    </>
  );
  // Au doigt (téléphone), 44 px de haut au moins : l'étiquette et la valeur n'en font que 43.
  const base = `-mx-2 -my-1 inline-flex min-h-11 min-w-0 flex-col items-start justify-center gap-px rounded-[8px] px-2 py-1 text-left @lg:min-h-0 ${wide ? "@lg:min-w-20" : ""}`;
  if (readOnly) return <span className={base}>{content}</span>;
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={`${label} : ${value ?? placeholder}${value && hint ? ` (${hint})` : ""}`}
      className={`${base} bg-field shadow-[inset_0_0_0_1px_var(--line-2)] transition-[box-shadow,scale] duration-150 hover:shadow-[inset_0_0_0_1px_var(--violet-ring)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet active:scale-[0.98]`}
    >
      {content}
    </button>
  );
}

// « dist. 3,1 km » en tout petit : sous le nom sur téléphone, sur le côté sur ordinateur.
function Estimate({ text, where }: { text: string; where: "under" | "side" | "repeat" }) {
  const place =
    where === "under"
      ? "basis-full pl-px -mt-0.5 @lg:hidden"
      : where === "side"
        ? "hidden self-center pt-3 @lg:block"
        : "self-center";
  return (
    <span
      className={`text-[10px] leading-[1.2] whitespace-nowrap text-muted tabular-nums ${place}`}
    >
      {text}
    </span>
  );
}

// « ⋯ » puis la poignée ⋮⋮ (glisser : Tâche 9). Cibles de 44 px de haut sur téléphone.
function RowActions({ id, name, ctx }: { id: string; name: string; ctx: RowContext }) {
  if (ctx.readOnly) return null;
  return (
    <div className="flex shrink-0 items-center self-center">
      <button
        type="button"
        onClick={() => ctx.onMenu?.(id)}
        aria-label={`Actions : ${name}`}
        className="grid size-11 place-items-center rounded-[9px] text-muted transition-[background-color,color,scale] duration-150 hover:bg-surface-2 hover:text-text active:scale-[0.94] @lg:size-[34px]"
      >
        <Ellipsis aria-hidden size={18} strokeWidth={2} />
      </button>
      <button
        type="button"
        data-grip={id}
        {...ctx.grip?.(id)}
        aria-label={`Déplacer (${name}) : glisser, ou flèches haut et bas`}
        title="Glisser pour déplacer"
        className="grid size-11 cursor-grab touch-none place-items-center rounded-[9px] text-faint transition-[background-color,color] duration-150 hover:bg-surface-2 hover:text-text active:cursor-grabbing @lg:h-[34px] @lg:w-[30px]"
      >
        <GripVertical aria-hidden size={16} strokeWidth={2} />
      </button>
    </div>
  );
}

// Le nom : un bouton avec son chevron (choisir un autre nom, Tâche 8 pour un exercice) ; une station
// garde son nom officiel.
function NameButton({
  name,
  onEdit,
  readOnly,
  quiet = false,
}: {
  name: string;
  onEdit: (() => void) | null;
  readOnly: boolean;
  quiet?: boolean;
}) {
  const text = quiet
    ? "text-[13.5px] font-semibold text-text-2"
    : "text-[15px] font-semibold text-text";
  if (readOnly || !onEdit) {
    return <span className={`min-w-0 leading-[1.3] [overflow-wrap:anywhere] ${text}`}>{name}</span>;
  }
  return (
    <button
      type="button"
      onClick={onEdit}
      className={`inline-flex min-w-0 items-center gap-1 rounded-[6px] text-left leading-[1.3] [overflow-wrap:anywhere] transition-colors duration-150 hover:text-violet-text ${text}`}
    >
      {name}
      <ChevronDown aria-hidden size={14} strokeWidth={2} className="shrink-0 text-faint" />
    </button>
  );
}

function RowFrame({
  id,
  bar,
  ctx,
  resting = false,
  children,
  name,
}: {
  id: string;
  bar: string;
  ctx: RowContext;
  resting?: boolean;
  children: ReactNode;
  name: string;
}) {
  const surface =
    resting && ctx.level === 0
      ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]"
      : rowSurface(ctx.level);
  return (
    <div
      data-block={id}
      className={`relative flex min-w-0 items-start gap-1.5 overflow-hidden rounded-[12px] pr-1.5 pl-5 ${resting ? "py-2" : "py-3"} ${surface}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${bar}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 self-center">{children}</div>
      <RowActions id={id} name={name} ctx={ctx} />
    </div>
  );
}

function Columns({
  block,
  columns,
  ctx,
  estimate,
}: {
  block: Step | Exercise;
  columns: FieldColumn[];
  ctx: RowContext;
  estimate: string | null;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-[22px] gap-y-2 @lg:gap-x-6">
      {columns.map((column) => (
        <ValueField
          key={column.field}
          label={column.label}
          value={column.value}
          hint={column.hint}
          readOnly={ctx.readOnly}
          onEdit={() => ctx.onEdit(block.id, column.field)}
        />
      ))}
      {estimate ? <Estimate text={estimate} where="side" /> : null}
    </div>
  );
}

const fieldContext = (ctx: RowContext) => ({
  sport: ctx.sport,
  inRounds: ctx.inRounds,
  athlete: ctx.athlete,
  ...(ctx.hyroxDivision ? { hyroxDivision: ctx.hyroxDivision } : {}),
});
const textContext = (ctx: RowContext): TextContext => ({
  sport: ctx.sport,
  inRepeat: ctx.inRepeat,
  inRounds: ctx.inRounds,
  ...(ctx.athlete ? { maxes: ctx.athlete.maxes } : {}),
  ...(ctx.hyroxDivision ? { hyroxDivision: ctx.hyroxDivision } : {}),
});

// --- Étape ---------------------------------------------------------------------------------------
function StepRow({ step, ctx }: { step: Step; ctx: RowContext }) {
  const name = stepName(step, stepSport(step, ctx));
  const resting = isResting(step);
  const columns = blockColumns(step, fieldContext(ctx));
  const estimate = ctx.inRepeat ? null : stepEstimateText(step, ctx.athlete, ctx.sport);
  const role = stepTag(step, ctx.sport);
  const notes = stepText(step, textContext(ctx)).sub;
  return (
    <RowFrame id={step.id} bar={stepBar(step, ctx)} ctx={ctx} resting={resting} name={name}>
      <div className="flex min-w-0 flex-col items-start gap-2 @lg:flex-row @lg:items-center @lg:gap-4">
        <div
          className={`flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 @lg:flex-none ${nameWidth(ctx.level)}`}
        >
          <NameButton
            name={name}
            quiet={resting}
            readOnly={ctx.readOnly}
            onEdit={step.station ? null : () => ctx.onEdit(step.id, "name")}
          />
          {role ? (
            <span className="text-[11.5px] font-semibold whitespace-nowrap text-faint">{role}</span>
          ) : null}
          {estimate ? <Estimate text={estimate} where="under" /> : null}
        </div>
        <Columns block={step} columns={columns} ctx={ctx} estimate={estimate} />
      </div>
      {notes.length > 0 ? (
        <p className="text-[12.5px] leading-[1.45] text-pretty text-muted">{notes.join(" · ")}</p>
      ) : null}
    </RowFrame>
  );
}

// --- Exercice ------------------------------------------------------------------------------------
function ExerciseRow({ exercise, ctx }: { exercise: Exercise; ctx: RowContext }) {
  const columns = blockColumns(exercise, fieldContext(ctx));
  // Les séries normales qui diffèrent (« Série 1 · 8 reps · 60 kg ») et l'échauffement : sous la
  // ligne ; quand elles sont toutes pareilles, les colonnes disent déjà tout.
  const lines = exerciseText(exercise, textContext(ctx)).lines.filter((line) =>
    /^(Série \d|Échauffement)/.test(line),
  );
  return (
    <RowFrame id={exercise.id} bar="bg-strength-fill" ctx={ctx} name={exercise.name}>
      <div className="flex min-w-0 flex-col items-start gap-2 @lg:flex-row @lg:items-center @lg:gap-4">
        <div
          className={`flex min-w-0 flex-wrap items-center gap-1.5 @lg:flex-none ${nameWidth(ctx.level)}`}
        >
          <NameButton
            name={exercise.name}
            readOnly={ctx.readOnly}
            onEdit={() =>
              ctx.onRename ? ctx.onRename(exercise.id) : ctx.onEdit(exercise.id, "name")
            }
          />
        </div>
        <Columns block={exercise} columns={columns} ctx={ctx} estimate={null} />
      </div>
      {lines.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-[13px] leading-[1.45] text-text-2 tabular-nums">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {exercise.note ? (
        <p className="text-[12.5px] leading-[1.45] text-pretty text-muted">{exercise.note}</p>
      ) : null}
    </RowFrame>
  );
}

// --- Texte libre ---------------------------------------------------------------------------------
function TextRow({ block, ctx }: { block: TextBlock3; ctx: RowContext }) {
  const body = (
    <>
      {block.title ? <span className="font-semibold text-text">{block.title}</span> : null}
      {block.lines.length > 0 ? (
        <span className="whitespace-pre-line">{block.lines.join("\n")}</span>
      ) : block.title ? null : (
        <span className="text-faint">Touche pour écrire</span>
      )}
    </>
  );
  const textClass =
    "flex min-w-0 flex-col gap-0.5 text-left text-[13.5px] leading-[1.5] font-medium text-text-2 [overflow-wrap:anywhere]";
  return (
    <div
      data-block={block.id}
      className="relative flex min-w-0 items-start gap-1.5 rounded-[12px] border border-dashed border-line-2 py-2.5 pr-1.5 pl-3"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="inline-flex items-center gap-[5px] text-[11.5px] font-bold text-muted">
          <AlignLeft aria-hidden size={13} strokeWidth={2.2} />
          Texte libre
        </span>
        {ctx.readOnly ? (
          <div className={textClass}>{body}</div>
        ) : (
          <button
            type="button"
            onClick={() => ctx.onEdit(block.id, "text")}
            className={`${textClass} rounded-[6px] transition-colors duration-150 hover:text-text`}
          >
            {body}
          </button>
        )}
      </div>
      <RowActions id={block.id} name={block.title ?? "Texte libre"} ctx={ctx} />
    </div>
  );
}

// --- Groupe --------------------------------------------------------------------------------------
const GROUP_ICONS: Record<Group["format"], LucideIcon> = {
  repeat: Repeat,
  superset: Link2,
  circuit: RotateCw,
  emom: Timer,
  amrap: Timer,
  fortime: Timer,
};

function GroupHead({ group, ctx }: { group: Group; ctx: RowContext }) {
  const text = groupText(group);
  const Icon = GROUP_ICONS[group.format];
  const { icon } = disciplineBar(ctx.sport);
  const label = group.format === "repeat" ? (group.title ?? "Répéter") : text.title;
  const edit = (field: FieldKey) => () => ctx.onEdit(group.id, field);
  const window = group.minutes ? group.minutes * 60 : group.timeCapSec;
  const times = group.times ?? 1;
  const estimate =
    group.format === "repeat" ? repeatEstimateText(group, ctx.athlete, ctx.sport) : null;

  return (
    <div className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-2">
      <span className="-mr-3 inline-flex items-center gap-1.5 text-[15px] leading-[1.3] font-semibold text-text">
        <Icon aria-hidden size={16} strokeWidth={2.2} className={`shrink-0 ${icon}`} />
        {label}
      </span>
      {group.format === "repeat" ? (
        <>
          {ctx.readOnly ? (
            <span className="text-[15px] font-bold text-violet-text tabular-nums">× {times}</span>
          ) : (
            <button
              type="button"
              onClick={edit("times")}
              aria-label={`Nombre de fois : ${times}`}
              className="inline-flex min-h-11 items-center rounded-[6px] px-[5px] py-0.5 text-[15px] font-bold text-violet-text tabular-nums underline decoration-[1.5px] underline-offset-4 transition-[background-color,scale] duration-150 hover:bg-violet-soft active:scale-[0.96] @lg:min-h-0"
            >
              × {times}
            </button>
          )}
          {group.skipLastRest ? (
            <span className="inline-flex h-[22px] items-center rounded-[6px] bg-chip px-[7px] text-[11.5px] font-semibold whitespace-nowrap text-text-2">
              sans la dernière récup
            </span>
          ) : null}
        </>
      ) : group.format === "emom" || group.format === "amrap" ? (
        <>
          <ValueField
            label="Durée"
            value={window ? formatDuration(window) : null}
            placeholder="à choisir"
            readOnly={ctx.readOnly}
            onEdit={edit("groupDuration")}
            wide={false}
          />
          <span className="text-[12.5px] text-muted">
            {group.format === "emom" ? "chaque minute" : "le plus de tours possible"}
          </span>
        </>
      ) : group.format === "fortime" ? (
        <ValueField
          label="Limite"
          value={group.timeCapSec ? formatDuration(group.timeCapSec) : null}
          placeholder="aucune"
          readOnly={ctx.readOnly}
          onEdit={edit("groupDuration")}
          wide={false}
        />
      ) : (
        <>
          <ValueField
            label={group.format === "circuit" ? "Tours" : "Séries"}
            value={String(times)}
            readOnly={ctx.readOnly}
            onEdit={edit("times")}
            wide={false}
          />
          <ValueField
            label="Repos"
            value={group.restSec !== undefined ? formatDuration(group.restSec) : null}
            readOnly={ctx.readOnly}
            onEdit={edit("groupRest")}
            wide={false}
          />
        </>
      )}
      {/* Réglages venus de la v2 que la maquette ne dessine pas : visibles seulement s'ils existent. */}
      {groupExtraColumns(group).map((column) => (
        <ValueField
          key={column.field}
          label={column.label}
          value={column.value}
          readOnly={ctx.readOnly}
          onEdit={edit(column.field)}
          wide={false}
        />
      ))}
      {estimate ? <Estimate text={estimate} where="repeat" /> : null}
    </div>
  );
}

function GroupRow({ group, ctx }: { group: Group; ctx: RowContext }) {
  const { bar } = disciplineBar(ctx.sport);
  const name = group.format === "repeat" ? `Répéter × ${group.times ?? 1}` : groupText(group).title;
  const inner: RowContext = {
    ...ctx,
    inRepeat: group.format === "repeat",
    inRounds: ROUND_FORMATS.has(group.format),
    level: ctx.level + 1,
  };
  const into = ctx.into === group.id;
  const addLabel =
    group.format === "repeat"
      ? "Ajouter dans la répétition"
      : group.format === "superset"
        ? "Ajouter un exercice"
        : "Ajouter dans ce bloc";
  return (
    <div
      data-block={group.id}
      className={`relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-[14px] pt-2.5 pr-1.5 pb-2 pl-5 ${groupSurface(ctx.level)} ${into ? "shadow-[inset_0_0_0_1.5px_var(--violet-ring)]" : ""}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${bar}`} />
      <div data-group-head className="flex min-w-0 items-center gap-1.5">
        <GroupHead group={group} ctx={ctx} />
        <RowActions id={group.id} name={name} ctx={ctx} />
      </div>
      <BlockList items={group.items} ctx={inner} body />
      {!ctx.readOnly && ctx.onInto ? (
        <button
          type="button"
          aria-pressed={into}
          onClick={() => ctx.onInto?.(group.id)}
          className={`-ml-1 inline-flex h-11 items-center gap-[5px] self-start rounded-[8px] px-2 text-[12.5px] font-semibold transition-[background-color,color,scale] duration-150 active:scale-[0.97] @lg:h-[30px] ${into ? "bg-violet-soft text-violet-text" : "text-muted hover:bg-violet-soft hover:text-violet-text"}`}
        >
          {into ? (
            <CornerDownRight aria-hidden size={14} strokeWidth={2.2} />
          ) : (
            <Plus aria-hidden size={14} strokeWidth={2.2} />
          )}
          {into ? "Les ajouts vont ici" : addLabel}
        </button>
      ) : null}
    </div>
  );
}

// --- Liste ---------------------------------------------------------------------------------------
export function BlockRow({ block, ctx }: { block: Block; ctx: RowContext }) {
  switch (block.t) {
    case "group":
      return <GroupRow group={block} ctx={ctx} />;
    case "text":
      return <TextRow block={block} ctx={ctx} />;
    case "exercise":
      return <ExerciseRow exercise={block} ctx={ctx} />;
    case "step":
      return <StepRow step={block} ctx={ctx} />;
  }
}

export function BlockList({
  items,
  ctx,
  body = false,
}: {
  items: Block[];
  ctx: RowContext;
  // Le corps d'un groupe : le glisser y vise la fin du groupe.
  body?: boolean;
}) {
  return (
    <div {...(body ? { "data-group-body": "" } : {})} className="flex min-w-0 flex-col gap-2">
      {items.map((block) => (
        <BlockRow key={block.id} block={block} ctx={ctx} />
      ))}
    </div>
  );
}
