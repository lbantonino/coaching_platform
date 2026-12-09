"use client";

import { useEffect, useRef, type DragEvent, type RefObject } from "react";

import type { Block } from "@/domain/training/blocks/schema";

import { LIBRARY_DRAG_TYPE } from "./library-panel";
import { dropTargetAt, type DropTarget } from "./use-block-drag";

// Glisser un élément de la bibliothèque sur la séance (ordinateur, maquette v18) : la même ligne
// violette que le glisser d'un bloc montre où il tombera ; lâcher l'ajoute à cet endroit. Hors de la
// liste (sous la séance, sur la barre d'écriture), il va à la fin.

const INTO_RING = "inset 0 0 0 2px var(--violet-ring)";

export function useLibraryDrop({
  root,
  items,
  onDrop,
}: {
  root: RefObject<HTMLElement | null>;
  items: Block[];
  onDrop: (key: string, target: DropTarget) => void;
}) {
  const line = useRef<HTMLDivElement | null>(null);
  const ring = useRef<HTMLElement | null>(null);

  const clear = () => {
    if (line.current) line.current.hidden = true;
    if (ring.current) ring.current.style.boxShadow = "";
    ring.current = null;
  };
  const aimAt = (x: number, y: number) =>
    root.current ? dropTargetAt(root.current, items, "", x, y) : null;

  useEffect(() => {
    const node = document.createElement("div");
    node.setAttribute("aria-hidden", "true");
    node.hidden = true;
    Object.assign(node.style, {
      position: "fixed",
      zIndex: "1001",
      height: "3px",
      borderRadius: "2px",
      background: "var(--violet)",
      pointerEvents: "none",
    });
    document.body.append(node);
    line.current = node;
    const hide = () => {
      node.hidden = true;
      if (ring.current) ring.current.style.boxShadow = "";
      ring.current = null;
    };
    window.addEventListener("dragend", hide);
    window.addEventListener("drop", hide);
    return () => {
      window.removeEventListener("dragend", hide);
      window.removeEventListener("drop", hide);
      node.remove();
      line.current = null;
    };
  }, []);

  const carries = (event: DragEvent) => event.dataTransfer.types.includes(LIBRARY_DRAG_TYPE);

  return {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!carries(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      const aim = aimAt(event.clientX, event.clientY);
      const node = line.current;
      if (!node) return;
      if (ring.current && ring.current !== aim?.into) {
        ring.current.style.boxShadow = "";
        ring.current = null;
      }
      if (!aim) {
        node.hidden = true;
        return;
      }
      if (aim.into && aim.into !== ring.current) {
        aim.into.style.boxShadow = INTO_RING;
        ring.current = aim.into;
      }
      const top = aim.pos === "before" ? aim.rect.top - 5 : aim.rect.bottom + 2;
      Object.assign(node.style, {
        left: `${aim.rect.left}px`,
        top: `${top}px`,
        width: `${aim.rect.width}px`,
      });
      node.hidden = false;
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      clear();
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!carries(event)) return;
      event.preventDefault();
      const key = event.dataTransfer.getData(LIBRARY_DRAG_TYPE);
      const aim = aimAt(event.clientX, event.clientY);
      clear();
      if (!key) return;
      onDrop(
        key,
        aim ? { owner: aim.owner, index: aim.index } : { owner: null, index: items.length },
      );
    },
  };
}
