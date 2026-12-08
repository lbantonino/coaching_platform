"use client";

import { GripVertical } from "lucide-react";

import type { useReorder } from "@/components/programs/use-reorder";

// Glisser une séance de la semaine par sa poignée (ordinateur, semaine « dans l'ordre », EDT-F06) :
// la poignée ⋮⋮ (aussi au clavier, flèches haut et bas) et le trait violet de l'endroit où elle va.
// Venus de l'ancien éditeur Running (tranche 2 du programme en blocs).

export function Handle({
  label,
  props,
}: {
  label: string;
  props: ReturnType<ReturnType<typeof useReorder>["handleProps"]>;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      {...props}
      className="-my-2 -ml-1 grid h-11 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-[8px] text-dlg-disabled focus-visible:outline-2 focus-visible:outline-violet active:cursor-grabbing"
    >
      <GripVertical aria-hidden size={14} strokeWidth={2.2} />
    </button>
  );
}

export function DropLine({ at }: { at: "before" | "after" | null }) {
  if (!at) return null;
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-violet ${at === "before" ? "-top-[5px]" : "-bottom-[5px]"}`}
    />
  );
}
