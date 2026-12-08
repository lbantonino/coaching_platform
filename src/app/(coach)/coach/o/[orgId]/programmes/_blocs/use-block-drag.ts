"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { locate, type Owner } from "@/domain/training/blocks/edit";
import type { Block, SessionContentV3 } from "@/domain/training/blocks/schema";

// Glisser un bloc par sa poignée ⋮⋮, façon Garmin (maquette : dropTargetAt, dragTick, endDrag) :
// au-delà de 4 px, un fantôme suit le doigt, une ligne violette montre où le bloc tombera, la page
// défile seule près des bords. Dans un groupe : la moitié basse de son en-tête vise sa tête, son
// corps vise sa fin. Au clavier, la poignée focalisée monte ou descend le bloc avec ↑ et ↓, et le
// focus reste sur elle.

export type DropTarget = { owner: Owner; index: number };

type Aim = DropTarget & { rect: DOMRect; pos: "before" | "after"; into: HTMLElement | null };

type Drag = {
  id: string;
  pointerId: number;
  grip: HTMLElement;
  startX: number;
  startY: number;
  // Rempli au-delà du seuil : le geste devient un glisser.
  live: {
    el: HTMLElement;
    ghost: HTMLElement;
    line: HTMLElement;
    dx: number;
    dy: number;
    x: number;
    y: number;
    aim: Aim | null;
    into: HTMLElement | null;
    raf: number;
  } | null;
};

const THRESHOLD = 4;
const EDGE = 56;
const INTO_RING = "inset 0 0 0 2px var(--violet-ring)";

// Un bloc de premier niveau : aucun bloc au-dessus de lui.
const isTop = (el: Element) => el.parentElement?.closest("[data-block]") === null;
const blockId = (el: Element) => (el as HTMLElement).dataset.block ?? "";

function lastRect(container: Element, top: boolean): DOMRect {
  const blocks = Array.from(container.querySelectorAll("[data-block]")).filter((el) =>
    top
      ? isTop(el)
      : el.parentElement?.closest("[data-block]") === container.closest("[data-block]"),
  );
  return (blocks.at(-1) ?? container).getBoundingClientRect();
}

// Où tomberait le bloc `id` lâché au point (x, y) de l'écran.
export function dropTargetAt(
  root: HTMLElement,
  items: Block[],
  id: string,
  x: number,
  y: number,
): Aim | null {
  const rr = root.getBoundingClientRect();
  const cx = Math.min(Math.max(x, rr.left + 4), rr.right - 4);
  const hit = document.elementFromPoint(cx, y);
  if (!hit || !root.contains(hit)) {
    if (y > rr.bottom) {
      return {
        owner: null,
        index: items.length,
        rect: lastRect(root, true),
        pos: "after",
        into: null,
      };
    }
    if (y < rr.top) {
      const first = Array.from(root.querySelectorAll("[data-block]")).find(isTop) ?? root;
      return {
        owner: null,
        index: 0,
        rect: first.getBoundingClientRect(),
        pos: "before",
        into: null,
      };
    }
    return null;
  }
  // Le bloc visé, jamais celui qu'on déplace ni ce qu'il contient.
  let el = hit.closest<HTMLElement>("[data-block]");
  while (el && (blockId(el) === id || el.parentElement?.closest(`[data-block="${id}"]`))) {
    el = el.parentElement?.closest<HTMLElement>("[data-block]") ?? null;
  }
  if (!el || !root.contains(el)) {
    return {
      owner: null,
      index: items.length,
      rect: lastRect(root, true),
      pos: "after",
      into: null,
    };
  }
  const found = locate(items, blockId(el));
  if (!found) return null;
  const owner = found.parent?.id ?? null;
  const block = found.list[found.index]!;
  const r = el.getBoundingClientRect();
  const parentGroup = found.parent
    ? (el.parentElement?.closest<HTMLElement>("[data-block]") ?? null)
    : null;
  if (block.t === "group") {
    const head = el.querySelector(":scope > [data-group-head]")?.getBoundingClientRect() ?? r;
    const body = el.querySelector<HTMLElement>(":scope > [data-group-body]");
    if (y < head.top + head.height / 2) {
      return { owner, index: found.index, rect: r, pos: "before", into: parentGroup };
    }
    if (y > r.bottom - 6) {
      return { owner, index: found.index + 1, rect: r, pos: "after", into: parentGroup };
    }
    if (y <= head.bottom || !body) {
      return {
        owner: block.id,
        index: 0,
        rect: (body ?? el).getBoundingClientRect(),
        pos: "before",
        into: el,
      };
    }
    return {
      owner: block.id,
      index: block.items.length,
      rect: lastRect(body, false),
      pos: "after",
      into: el,
    };
  }
  const before = y < r.top + r.height / 2;
  return {
    owner,
    index: before ? found.index : found.index + 1,
    rect: r,
    pos: before ? "before" : "after",
    into: parentGroup,
  };
}

export function useBlockDrag({
  root,
  content,
  onMove,
  onStep,
}: {
  root: RefObject<HTMLElement | null>;
  content: SessionContentV3;
  onMove: (id: string, owner: Owner, index: number) => void;
  // ↑ (-1) ou ↓ (1) au clavier ; vrai si le bloc a bougé.
  onStep: (id: string, direction: -1 | 1) => boolean;
}) {
  const latest = useRef({ content, onMove, onStep });
  useEffect(() => {
    latest.current = { content, onMove, onStep };
  }, [content, onMove, onStep]);
  const drag = useRef<Drag | null>(null);
  // La poignée à refocaliser une fois le bloc redessiné à sa nouvelle place.
  const refocus = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    root.current?.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus();
  }, [content, root]);

  useEffect(() => {
    function aim() {
      const d = drag.current;
      const live = d?.live;
      if (!d || !live || !root.current) return;
      const target = dropTargetAt(root.current, latest.current.content.items, d.id, live.x, live.y);
      live.aim = target;
      if (live.into && live.into !== target?.into) {
        live.into.style.boxShadow = "";
        live.into = null;
      }
      if (!target) {
        live.line.hidden = true;
        return;
      }
      if (target.into && target.into !== live.into) {
        target.into.style.boxShadow = INTO_RING;
        live.into = target.into;
      }
      const top = target.pos === "before" ? target.rect.top - 5 : target.rect.bottom + 2;
      Object.assign(live.line.style, {
        left: `${target.rect.left}px`,
        top: `${top}px`,
        width: `${target.rect.width}px`,
      });
      live.line.hidden = false;
    }

    // Près du bord haut ou bas de l'écran, la page défile seule, plus vite près du bord.
    function tick() {
      const live = drag.current?.live;
      if (!live) return;
      let step = 0;
      if (live.y < EDGE) step = -Math.min(22, Math.ceil((EDGE - live.y) / 3));
      else if (live.y > window.innerHeight - EDGE) {
        step = Math.min(22, Math.ceil((live.y - (window.innerHeight - EDGE)) / 3));
      }
      if (step) {
        const before = window.scrollY;
        window.scrollBy(0, step);
        if (window.scrollY !== before) aim();
      }
      live.raf = requestAnimationFrame(tick);
    }

    function finish(apply: boolean) {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      try {
        d.grip.releasePointerCapture(d.pointerId);
      } catch {
        // Capture déjà rendue : rien à faire.
      }
      const live = d.live;
      if (!live) return;
      cancelAnimationFrame(live.raf);
      live.ghost.remove();
      live.line.remove();
      live.el.style.opacity = "";
      if (live.into) live.into.style.boxShadow = "";
      document.body.style.cursor = "";
      if (apply && live.aim) latest.current.onMove(d.id, live.aim.owner, live.aim.index);
    }

    const move = (event: globalThis.PointerEvent) => {
      const d = drag.current;
      if (!d || event.pointerId !== d.pointerId) return;
      if (!d.live) {
        if (Math.hypot(event.clientX - d.startX, event.clientY - d.startY) <= THRESHOLD) return;
        const el = root.current?.querySelector<HTMLElement>(`[data-block="${d.id}"]`);
        if (!el) return;
        const r = el.getBoundingClientRect();
        const ghost = el.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-block");
        ghost.querySelectorAll("[data-block],[data-grip]").forEach((node) => {
          node.removeAttribute("data-block");
          node.removeAttribute("data-grip");
        });
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, {
          position: "fixed",
          zIndex: "1000",
          pointerEvents: "none",
          margin: "0",
          width: `${r.width}px`,
          left: `${r.left}px`,
          top: `${r.top}px`,
          boxShadow: "var(--dlg-shadow)",
          opacity: "0.97",
          transform: "rotate(-0.6deg) scale(1.01)",
        });
        const line = document.createElement("div");
        line.setAttribute("aria-hidden", "true");
        line.hidden = true;
        Object.assign(line.style, {
          position: "fixed",
          zIndex: "1001",
          height: "3px",
          borderRadius: "2px",
          background: "var(--violet)",
          pointerEvents: "none",
        });
        document.body.append(ghost, line);
        el.style.opacity = "0.35";
        document.body.style.cursor = "grabbing";
        d.live = {
          el,
          ghost,
          line,
          dx: d.startX - r.left,
          dy: d.startY - r.top,
          x: event.clientX,
          y: event.clientY,
          aim: null,
          into: null,
          raf: requestAnimationFrame(tick),
        };
      }
      const live = d.live;
      live.x = event.clientX;
      live.y = event.clientY;
      live.ghost.style.left = `${event.clientX - live.dx}px`;
      live.ghost.style.top = `${event.clientY - live.dy}px`;
      aim();
    };
    const up = (event: globalThis.PointerEvent) => {
      if (drag.current && event.pointerId === drag.current.pointerId) finish(true);
    };
    const cancel = (event: globalThis.PointerEvent) => {
      if (drag.current && event.pointerId === drag.current.pointerId) finish(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && drag.current?.live) finish(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape);
      finish(false);
    };
  }, [root]);

  const gripProps = useCallback(
    (id: string) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (drag.current || (event.pointerType === "mouse" && event.button !== 0)) return;
        event.preventDefault();
        const grip = event.currentTarget;
        try {
          grip.setPointerCapture(event.pointerId);
        } catch {
          // Sans capture, le geste marche quand même.
        }
        drag.current = {
          id,
          pointerId: event.pointerId,
          grip,
          startX: event.clientX,
          startY: event.clientY,
          live: null,
        };
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const direction = event.key === "ArrowUp" ? -1 : 1;
        const found = locate(latest.current.content.items, id);
        if (!found || !latest.current.onStep(id, direction)) return;
        refocus.current = id;
        setAnnouncement(`Bloc déplacé en position ${found.index + direction + 1}.`);
      },
    }),
    [],
  );

  return { gripProps, announcement };
}
