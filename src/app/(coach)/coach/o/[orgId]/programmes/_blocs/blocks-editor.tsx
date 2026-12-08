"use client";

import { useState } from "react";

import { findBlock, locate, updateBlock } from "@/domain/training/blocks/edit";
import {
  applyField,
  fieldSpec,
  type FieldContext,
  type FieldKey,
} from "@/domain/training/blocks/fields";
import type { AthleteValues } from "@/domain/training/blocks/hints";
import type { SessionContentV3 } from "@/domain/training/blocks/schema";
import type { AimDefaults } from "@/domain/training/program-plan";
import type { LibraryChoice } from "@/features/programs/library-choices";

import { BlockList, type RowContext } from "./block-rows";
import { FieldSheet } from "./field-sheet";

// L'éditeur d'une séance en blocs (tranche 2) : la liste des blocs et la fiche de la valeur touchée.
// Il ne garde que l'état de l'édition : le contenu vient de la page, chaque changement repart par
// `onChange` (la page enregistre). Les Tâches 8 et 9 y ajoutent les menus, les ajouts et le glisser.

const ROUND_FORMATS = new Set(["superset", "circuit", "emom", "amrap", "fortime"]);

export type BlocksEditorProps = {
  content: SessionContentV3;
  onChange: (next: SessionContentV3) => void;
  athlete: AthleteValues | null;
  aims: AimDefaults;
  readOnly: boolean;
  library: LibraryChoice[];
  sessionTitle: string;
};

type Editing = {
  id: string;
  field: FieldKey;
  mode?: string;
  open: boolean;
  // Chaque ouverture repart de la valeur du bloc.
  seq: number;
};

export function BlocksEditor({ content, onChange, athlete, readOnly }: BlocksEditorProps) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Le contexte d'un bloc : sa séance, et s'il compte en tours (dans un superset, un circuit…).
  const contextOf = (id: string): FieldContext => {
    const parent = locate(content.items, id)?.parent ?? null;
    return {
      sport: content.sport,
      inRounds: parent !== null && ROUND_FORMATS.has(parent.format),
      athlete,
      ...(content.hyroxDivision ? { hyroxDivision: content.hyroxDivision } : {}),
    };
  };

  const block = editing ? findBlock(content.items, editing.id) : null;
  const ctx = editing ? contextOf(editing.id) : null;
  const spec = block && editing && ctx ? fieldSpec(block, editing.field, ctx, editing.mode) : null;

  const open = (id: string, field: FieldKey) => {
    setError(null);
    setEditing((previous) => ({ id, field, open: true, seq: (previous?.seq ?? 0) + 1 }));
  };
  const close = () => setEditing((previous) => (previous ? { ...previous, open: false } : null));
  const chooseMode = (mode: string) => {
    setError(null);
    setEditing((previous) => (previous ? { ...previous, mode } : null));
  };
  const submit = (raw: string) => {
    if (!block || !editing || !ctx || !spec) return;
    const result = applyField(block, editing.field, spec.mode, raw, ctx);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    onChange({ ...content, items: updateBlock(content.items, block.id, () => result.block) });
    close();
  };

  const rowContext: RowContext = {
    sport: content.sport,
    athlete,
    ...(content.hyroxDivision ? { hyroxDivision: content.hyroxDivision } : {}),
    inRepeat: false,
    inRounds: false,
    level: 0,
    readOnly,
    onEdit: open,
  };

  return (
    <div className="@container flex min-w-0 flex-col gap-2">
      <BlockList items={content.items} ctx={rowContext} />
      <FieldSheet
        open={editing?.open ?? false}
        spec={spec}
        formKey={editing ? `${editing.seq}:${editing.mode ?? ""}` : ""}
        error={error}
        onMode={chooseMode}
        onSubmit={submit}
        onClose={close}
      />
    </div>
  );
}
