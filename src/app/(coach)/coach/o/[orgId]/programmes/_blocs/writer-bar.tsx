"use client";

import { AlignLeft, CircleHelp, CornerDownLeft, Pencil, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { previewRows } from "@/domain/training/blocks/cards";
import { parseText, type LearnedWord, type ParseContext } from "@/domain/training/blocks/parse";
import { sportLabels, type Block, type SessionContentV3 } from "@/domain/training/blocks/schema";

// La barre d'écriture sous la séance (maquette v18, writerHtml) : le coach écrit comme sur un papier.
// Entrée ajoute la ligne (un bloc, ou plusieurs) ; Maj + Entrée passe à la ligne pour écrire toute la
// séance d'un coup ; on peut aussi la coller. Dessous, « Voici ce que j'ai compris » : ce qui sera
// ajouté, avant de l'ajouter. Un mot inconnu pose sa question (« Padel », un sport ou un exercice ?) :
// la réponse est retenue pour l'organisation et l'aperçu change aussitôt.

export type WriterMode =
  | { kind: "add"; into: { title: string; format: ParseContext["inGroup"] } | null }
  | { kind: "replace" };

export type WriterBarProps = {
  content: SessionContentV3;
  text: string;
  onText: (text: string) => void;
  mode: WriterMode;
  // « Sortir » du groupe, ou annuler « Ranger en blocs ».
  onLeave: () => void;
  learned: LearnedWord[];
  library: { id: string; name: string }[];
  onLearn: (name: string, kind: LearnedWord["kind"]) => void;
  onSubmit: (blocks: Block[], free: number) => void;
  // Chaque changement redonne la main à la barre (« Ranger en blocs », « Voir un exemple »).
  focusSeq: number;
};

const PLACEHOLDERS: Partial<Record<SessionContentV3["sport"], string>> = {
  running: "Écris un bloc : 6 x 1000 m à 4:10, 2 min de récup",
  strength: "Écris un bloc : squat 4 x 8 à 90 kg, 2 min de repos",
  hyrox: "Écris un bloc : sled push, 20 wall balls",
};

const EXAMPLES: Partial<Record<SessionContentV3["sport"], string>> = {
  running: "Échauffement 20 min\n6 x 1000 m à 4:10, 2 min de récup\nRetour au calme 10 min",
  strength:
    "Squat 4 x 8 à 60 kg, 2 min de repos\nSuperset 3 tours : 10 pompes + 8 tractions\nGainage 3 x 45 s",
  hyrox: "Course 1 km\n3 tours :\n- 20 wall balls\n- 50 m farmers carry\nSled push",
  cycling: "Vélo 15 min zone 1\n3 x 8 min à 90 % FTP, 4 min de récup\nVélo 10 min zone 1",
};

function exampleOf(content: SessionContentV3): string {
  const known = EXAMPLES[content.sport];
  if (known) return known;
  const sport =
    content.sport === "other" ? (content.sportName ?? "Vélo") : sportLabels[content.sport];
  return `${sport} 10 min zone 1\n3 x 10 min zone 3, 2 min de récup\n${sport} 5 min zone 1`;
}

// Au-delà, la barre défile au lieu de grandir.
const MAX_HEIGHT = 240;

export function WriterBar({
  content,
  text,
  onText,
  mode,
  onLeave,
  learned,
  library,
  onLearn,
  onSubmit,
  focusSeq,
}: WriterBarProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [asked, setAsked] = useState<Set<string>>(() => new Set());
  const into = mode.kind === "add" ? mode.into : null;

  const parsed = useMemo(() => {
    if (!text.trim()) return null;
    const ctx: ParseContext = {
      sport: content.sport,
      ...(content.sportName ? { sportName: content.sportName } : {}),
      inGroup: into?.format ?? null,
      learned,
      library,
    };
    return parseText(text, ctx);
  }, [text, content.sport, content.sportName, into?.format, learned, library]);
  const rows = useMemo(
    () => (parsed ? previewRows({ ...content, items: parsed.items }) : []),
    [parsed, content],
  );
  const questions = (parsed?.questions ?? []).filter((question) => !asked.has(question.key));

  // La barre grandit avec ce qu'on écrit (jusqu'à MAX_HEIGHT).
  useLayoutEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  useLayoutEffect(() => {
    if (focusSeq === 0) return;
    const node = area.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  }, [focusSeq]);

  const submit = () => {
    if (!parsed || parsed.items.length === 0) return;
    onSubmit(parsed.items, parsed.free);
    setAsked(new Set());
    area.current?.focus();
  };

  const answer = (key: string, name: string, kind: LearnedWord["kind"]) => {
    setAsked((current) => new Set(current).add(key));
    onLearn(name, kind);
  };

  const placeholder = into
    ? `Écris ce qui va dans « ${into.title} »`
    : mode.kind === "replace"
      ? "Réécris le texte"
      : content.items.length > 0
        ? "Écris le bloc suivant, ou plusieurs lignes"
        : (PLACEHOLDERS[content.sport] ?? "Écris un bloc : 3 x 8 min zone 4, 4 min de récup");
  const has = text.trim().length > 0;

  return (
    <div data-writer className="flex min-w-0 flex-col gap-2">
      {into || mode.kind === "replace" ? (
        <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-violet-text">
          {into ? (
            <CornerDownLeft aria-hidden size={14} strokeWidth={2.2} className="shrink-0" />
          ) : (
            <Pencil aria-hidden size={14} strokeWidth={2.2} className="shrink-0" />
          )}
          <span className="min-w-0 truncate">
            {into ? `Dans « ${into.title} »` : "Réécris le texte libre"}
          </span>
          <button
            type="button"
            onClick={onLeave}
            className="-my-2 ml-auto inline-flex h-11 shrink-0 items-center gap-1 rounded-[8px] px-2 text-muted transition-[background-color,color,scale] duration-150 hover:bg-chip hover:text-text active:scale-[0.97] @lg:h-8"
          >
            <X aria-hidden size={14} strokeWidth={2.2} />
            {into ? "Sortir" : "Annuler"}
          </button>
        </div>
      ) : null}

      <div className="flex min-w-0 items-end gap-1.5 rounded-[14px] bg-field p-1.5 pl-3 shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow duration-150 focus-within:shadow-[inset_0_0_0_1.5px_var(--violet-ring)]">
        <textarea
          ref={area}
          rows={1}
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
          placeholder={placeholder}
          aria-label="Écrire un bloc ou toute la séance"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          className="min-h-11 min-w-0 flex-1 resize-none bg-transparent py-[11px] text-[16px] leading-[1.4] text-text outline-none placeholder:text-faint @lg:min-h-9 @lg:py-[7px] @lg:text-[14.5px]"
        />
        <button
          type="button"
          aria-label="Ajouter"
          disabled={!has}
          onClick={submit}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-cta text-on-cta transition-[background-color,scale,opacity] duration-150 hover:bg-cta-hover active:scale-[0.96] disabled:bg-chip disabled:text-faint @lg:size-9"
        >
          <CornerDownLeft aria-hidden size={17} strokeWidth={2.2} />
        </button>
      </div>

      {has ? (
        <div
          aria-live="polite"
          className="flex max-h-[320px] min-w-0 flex-col gap-1 overflow-y-auto rounded-[12px] bg-surface-2 px-3 py-2.5"
        >
          <p className="text-[11.5px] font-bold text-muted">Voici ce que j&apos;ai compris</p>
          {rows.map((row, index) =>
            row.kind === "free" ? (
              <div key={index} className="flex min-w-0 flex-col gap-0.5 py-0.5">
                <span className="inline-flex items-center gap-[5px] text-[11.5px] font-semibold text-muted">
                  <AlignLeft aria-hidden size={12} strokeWidth={2.2} />
                  Texte libre, gardé tel quel
                </span>
                <span className="text-[13.5px] leading-[1.45] text-text-2 [overflow-wrap:anywhere]">
                  {row.text}
                </span>
              </div>
            ) : (
              <div
                key={index}
                style={{ paddingLeft: row.depth * 14 }}
                className={`text-[13.5px] leading-[1.45] [overflow-wrap:anywhere] ${row.strong ? "font-semibold text-text" : "text-text"}`}
              >
                {row.text}
              </div>
            ),
          )}
          {questions.map((question) => (
            <div
              key={question.key}
              className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-line pt-2"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-text">
                <CircleHelp aria-hidden size={14} strokeWidth={2.2} className="shrink-0" />«{" "}
                {question.name} », c&apos;est un sport ou un exercice ?
              </span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => answer(question.key, question.name, "sport")}
                  className={answerClass}
                >
                  Un sport
                </button>
                <button
                  type="button"
                  onClick={() => answer(question.key, question.name, "exercise")}
                  className={answerClass}
                >
                  Un exercice
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[1.45] text-muted">
        <span className="max-lg:hidden">
          Entrée : ajouter · Maj + Entrée : nouvelle ligne, pour écrire toute la séance
        </span>
        <span className="lg:hidden">Un bloc par ligne ; tu peux aussi coller toute la séance</span>
        {has ? null : (
          <button
            type="button"
            onClick={() => onText(exampleOf(content))}
            className="-my-2 inline-flex h-11 items-center rounded-[8px] px-1.5 font-semibold text-violet-text transition-[background-color,scale] duration-150 hover:bg-violet-soft active:scale-[0.97] @lg:h-7"
          >
            Voir un exemple
          </button>
        )}
      </p>
    </div>
  );
}

const answerClass =
  "inline-flex h-11 items-center rounded-[9px] bg-field px-3 text-[13px] font-semibold text-text shadow-[inset_0_0_0_1px_var(--line-2)] transition-[box-shadow,scale] duration-150 hover:shadow-[inset_0_0_0_1px_var(--violet-ring)] active:scale-[0.97] @lg:h-8";
