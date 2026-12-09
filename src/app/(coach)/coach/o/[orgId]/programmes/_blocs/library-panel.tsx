"use client";

import {
  Activity,
  AlignLeft,
  CornerDownRight,
  Dumbbell,
  Flag,
  Flame,
  Footprints,
  Library,
  Link2,
  Pause,
  Plus,
  Repeat,
  RotateCw,
  Search,
  Timer,
  WandSparkles,
  Wind,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import { SegmentedControl } from "@/components/ui/segmented-control";

import {
  librarySections,
  type LibIcon,
  type LibraryContext,
} from "@/domain/training/blocks/library";

// La bibliothèque d'une séance (maquette v18, libBody, filterLib) : une recherche, puis les étapes,
// exercices, formats, stations Hyrox, autres sports et texte libre, rangés selon le sport de la
// séance. Toucher ajoute à la fin (ou dans le groupe choisi) ; sur ordinateur, on peut aussi glisser
// un élément à l'endroit voulu dans la séance. Au clavier : ↓ depuis la recherche, ↑ et ↓ entre les
// éléments, Entrée ajoute (le focus reste), Échap revient à la recherche.
// Onglet « Modèles » (maquette gabaritsHtml) : « Mes modèles » d'abord, puis ceux de Coory ; toucher un
// modèle remplit la séance (vide) ou ajoute ses blocs à la fin.

export const LIBRARY_DRAG_TYPE = "application/x-coory-library";

const ICONS: Record<LibIcon, LucideIcon> = {
  flame: Flame,
  footprints: Footprints,
  activity: Activity,
  pause: Pause,
  wind: Wind,
  repeat: Repeat,
  dumbbell: Dumbbell,
  link: Link2,
  rotate: RotateCw,
  timer: Timer,
  flag: Flag,
  text: AlignLeft,
};

// Un modèle de séance proposé : son nom et sa ligne (« 50 min · Z2 »).
export type TemplatePick = { id: string; source: "mine" | "coory"; title: string; detail: string };

// Pas encore de lien vers l'éditeur de modèle (tranche 5) : on dit comment en créer un aujourd'hui.
const NO_MODEL =
  "Aucun modèle à toi pour l'instant. Crée-en un avec le menu « ⋯ » d'une séance, « Enregistrer comme modèle ».";

type Tab = "lib" | "models";
type Source = TemplatePick["source"];

export type LibraryPanelProps = {
  context: LibraryContext;
  // `keyboard` : ajouté par Entrée (la recherche reste, le focus aussi). « Créer l'exercice « X » »
  // arrive en `new:X` : l'exercice est ajouté et Coory retient le mot.
  onPick: (key: string, keyboard: boolean) => void;
  // Sur ordinateur : « Dans « Superset » · Sortir » au-dessus de la recherche.
  into?: { title: string; onLeave: () => void } | null;
  draggable?: boolean;
  // Sous la bibliothèque : comment ajouter (ordinateur : toucher ou glisser).
  tip?: ReactNode;
  // L'onglet « Modèles » n'existe que si la page donne des modèles.
  templates?: TemplatePick[];
  onTemplate?: (id: string) => void;
};

const itemClass =
  "group/lib flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2.5 text-left transition-[background-color,scale] duration-150 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet active:scale-[0.98] lg:min-h-9";

const tabLabel = (Icon: LucideIcon, text: string) => (
  <span className="inline-flex items-center gap-1.5">
    <Icon aria-hidden size={15} strokeWidth={2} />
    {text}
  </span>
);

export function LibraryPanel({
  context,
  onPick,
  into,
  draggable = false,
  tip,
  templates,
  onTemplate,
}: LibraryPanelProps) {
  const [tab, setTab] = useState<Tab>("lib");
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const { sections, create } = useMemo(() => librarySections(context, query), [context, query]);
  const shown = sections.reduce((count, section) => count + section.items.length, 0);

  const items = () =>
    Array.from(root.current?.querySelectorAll<HTMLButtonElement>("[data-lib-item]") ?? []);
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    items()[0]?.focus();
  };
  const onItemKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      search.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const list = items();
    const at = list.indexOf(event.currentTarget);
    if (event.key === "ArrowUp" && at <= 0) {
      search.current?.focus();
      return;
    }
    list[Math.min(list.length - 1, at + (event.key === "ArrowDown" ? 1 : -1))]?.focus();
  };
  // Un clic au doigt ou à la souris vide la recherche ; Entrée la garde (detail = 0).
  const pick = (key: string) => (event: MouseEvent<HTMLButtonElement>) => {
    const keyboard = event.detail === 0;
    onPick(key, keyboard);
    if (!keyboard) setQuery("");
  };

  const tabs = templates ? (
    <SegmentedControl<Tab>
      label="Bibliothèque ou modèles"
      value={tab}
      onChange={setTab}
      size="full"
      options={[
        { value: "lib", label: tabLabel(Library, "Bibliothèque") },
        { value: "models", label: tabLabel(WandSparkles, "Modèles") },
      ]}
    />
  ) : null;

  if (templates && tab === "models") {
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {tabs}
        <TemplateList templates={templates} onTemplate={onTemplate} />
      </div>
    );
  }

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-3">
      {tabs}
      {into ? (
        <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-violet-text">
          <CornerDownRight aria-hidden size={14} strokeWidth={2.2} className="shrink-0" />
          <span className="min-w-0 truncate">Dans « {into.title} »</span>
          <button
            type="button"
            onClick={into.onLeave}
            className="-my-2 ml-auto inline-flex h-11 shrink-0 items-center gap-1 rounded-[8px] px-2 text-muted transition-[background-color,color,scale] duration-150 hover:bg-chip hover:text-text active:scale-[0.97] lg:h-8"
          >
            <X aria-hidden size={14} strokeWidth={2.2} />
            Sortir
          </button>
        </div>
      ) : null}

      <label htmlFor={searchId} className="relative flex items-center">
        <span className="sr-only">Chercher dans la bibliothèque</span>
        <Search
          aria-hidden
          size={16}
          strokeWidth={2}
          className="pointer-events-none absolute left-3 text-muted"
        />
        <input
          id={searchId}
          ref={search}
          data-library-search
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
          placeholder="Rechercher"
          autoComplete="off"
          enterKeyHint="go"
          className="h-11 w-full min-w-0 rounded-[12px] bg-field pr-3 pl-9 text-[16px] text-text shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow duration-150 outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_1.5px_var(--violet-ring)] lg:h-10 lg:text-[14px]"
        />
      </label>

      {sections.map((section) => (
        <section
          key={section.id}
          aria-label={section.title}
          className="flex min-w-0 flex-col gap-0.5"
        >
          <h3 className="px-2.5 pb-0.5 text-[12px] font-bold text-muted">{section.title}</h3>
          {section.items.map((entry) => {
            const Icon = ICONS[entry.icon];
            return (
              <button
                key={entry.key}
                type="button"
                data-lib-item
                data-lib-key={entry.key}
                draggable={draggable}
                onDragStart={(event) => {
                  event.dataTransfer.setData(LIBRARY_DRAG_TYPE, entry.key);
                  event.dataTransfer.setData("text/plain", entry.label);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={pick(entry.key)}
                onKeyDown={onItemKey}
                aria-label={entry.detail ? `${entry.label}, ${entry.detail}` : entry.label}
                className={`${itemClass} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
              >
                <Icon aria-hidden size={16} strokeWidth={2} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-text">
                  {entry.label}
                </span>
                {entry.detail ? (
                  <span className="shrink-0 text-[12px] text-muted tabular-nums">
                    {entry.detail}
                  </span>
                ) : (
                  <Plus
                    aria-hidden
                    size={15}
                    strokeWidth={2}
                    className="shrink-0 text-faint transition-colors duration-150 group-hover/lib:text-text"
                  />
                )}
              </button>
            );
          })}
        </section>
      ))}
      {/* Les résultats d'abord : ↓ depuis la recherche tombe sur un vrai exercice. */}
      {create ? (
        <div className="flex flex-col gap-1">
          {shown === 0 ? (
            <p className="text-[13px] text-muted">Rien de tel dans la bibliothèque.</p>
          ) : null}
          <button
            type="button"
            data-lib-item
            onClick={pick(`new:${create}`)}
            onKeyDown={onItemKey}
            className={itemClass}
          >
            <Plus aria-hidden size={16} strokeWidth={2.2} className="shrink-0 text-violet-text" />
            <span className="min-w-0 truncate text-[13.5px] font-semibold text-violet-text">
              Créer l&apos;exercice « {create} »
            </span>
          </button>
        </div>
      ) : null}
      {tip}
    </div>
  );
}

function TemplateList({
  templates,
  onTemplate,
}: {
  templates: TemplatePick[];
  onTemplate: ((id: string) => void) | undefined;
}) {
  const [source, setSource] = useState<Source>("mine");
  const list = templates.filter((template) => template.source === source);
  return (
    <>
      <SegmentedControl<Source>
        label="Origine des modèles"
        value={source}
        onChange={setSource}
        size="page"
        options={[
          { value: "mine", label: "Mes modèles" },
          { value: "coory", label: "Coory" },
        ]}
      />
      {list.length === 0 ? (
        <p className="px-2.5 text-[13px] leading-[1.5] text-pretty text-muted">
          {source === "mine" ? NO_MODEL : "Aucun modèle Coory pour l'instant."}
        </p>
      ) : (
        <>
          <ul className="flex min-w-0 flex-col gap-0.5">
            {list.map((template) => (
              <li key={template.id}>
                <button
                  type="button"
                  data-template={template.id}
                  onClick={() => onTemplate?.(template.id)}
                  aria-label={
                    template.detail ? `${template.title}, ${template.detail}` : template.title
                  }
                  className="flex min-h-[52px] w-full min-w-0 flex-col items-start justify-center gap-0.5 rounded-[10px] px-2.5 py-2 text-left transition-[background-color,scale] duration-150 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet active:scale-[0.98] lg:min-h-11"
                >
                  <span className="w-full min-w-0 truncate text-[13.5px] font-semibold text-text">
                    {template.title}
                  </span>
                  {template.detail ? (
                    <span className="text-[12px] leading-[1.4] text-pretty text-muted">
                      {template.detail}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          <p className="px-2.5 text-[12px] leading-[1.45] text-muted">
            Touche un modèle pour remplir la séance.
          </p>
        </>
      )}
    </>
  );
}
