import { BLOCK_LIMITS, eachBlock, type Block, type Exercise, type Group } from "./schema";

// Les opérations de l'éditeur de séance (tranche 2) : toutes pures, l'entrée n'est jamais modifiée
// (l'éditeur garde l'ancienne liste pour « Annuler »). Un bloc se repère par son id ; une liste par
// son « propriétaire » : l'id d'un groupe, ou null pour la séance elle-même.

export type Owner = string | null;
export type Located = { list: Block[]; index: number; parent: Group | null; depth: number };
export type EditResult = { items: Block[]; changed: boolean; error?: string; focusId?: string };

// « b » + 10 caractères en base 36 : conforme à itemIdSchema, sans collision en pratique.
export function newBlockId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `b${Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")}`;
}

export function locate(
  items: Block[],
  id: string,
  parent: Group | null = null,
  depth = 0,
): Located | null {
  for (let index = 0; index < items.length; index++) {
    const block = items[index]!;
    if (block.id === id) return { list: items, index, parent, depth };
    if (block.t === "group") {
      const inner = locate(block.items, id, block, depth + 1);
      if (inner) return inner;
    }
  }
  return null;
}

export function findBlock(items: Block[], id: string): Block | null {
  const found = locate(items, id);
  return found ? found.list[found.index]! : null;
}

const unchanged = (items: Block[]): EditResult => ({ items, changed: false });
const ownerOf = (found: Located): Owner => found.parent?.id ?? null;

// Réécrit la liste d'un propriétaire ; les branches non touchées gardent leur référence.
function editList(items: Block[], owner: Owner, change: (list: Block[]) => Block[]): Block[] {
  if (owner === null) return change(items);
  let touched = false;
  const next = items.map((block) => {
    if (block.t !== "group") return block;
    if (block.id === owner) {
      touched = true;
      return { ...block, items: change(block.items) };
    }
    const inner = editList(block.items, owner, change);
    if (inner === block.items) return block;
    touched = true;
    return { ...block, items: inner };
  });
  return touched ? next : items;
}

// Un groupe vidé disparaît (en remontant : un groupe qui ne contenait que lui disparaît aussi).
function pruneEmpty(items: Block[]): Block[] {
  let touched = false;
  const out: Block[] = [];
  for (const block of items) {
    if (block.t !== "group") {
      out.push(block);
      continue;
    }
    const inner = pruneEmpty(block.items);
    if (inner.length === 0) {
      touched = true;
      continue;
    }
    if (inner !== block.items) touched = true;
    out.push(inner === block.items ? block : { ...block, items: inner });
  }
  return touched ? out : items;
}

// Les plafonds du schéma (BLOCK_LIMITS), vérifiés avant d'accepter le résultat.
function limitError(items: Block[]): string | undefined {
  if (items.length > BLOCK_LIMITS.top) {
    return `Au plus ${BLOCK_LIMITS.top} blocs au premier niveau.`;
  }
  let total = 0;
  let tooDeep = false;
  let crowded = false;
  eachBlock(items, (block, depth) => {
    total += 1;
    if (block.t !== "group") return;
    if (depth >= BLOCK_LIMITS.depth) tooDeep = true;
    if (block.items.length > BLOCK_LIMITS.top) crowded = true;
  });
  if (tooDeep) return `Au plus ${BLOCK_LIMITS.depth} niveaux de blocs imbriqués.`;
  if (total > BLOCK_LIMITS.total) return `Au plus ${BLOCK_LIMITS.total} blocs dans une séance.`;
  if (crowded) return `Au plus ${BLOCK_LIMITS.top} blocs dans un groupe.`;
  return undefined;
}

function commit(before: Block[], next: Block[], focusId?: string): EditResult {
  const error = limitError(next);
  if (error) return { items: before, changed: false, error };
  return { items: next, changed: true, ...(focusId ? { focusId } : {}) };
}

// Copie profonde avec de nouveaux ids (le bloc et tout ce qu'il contient).
export function reid(block: Block): Block {
  if (block.t === "group") return { ...block, id: newBlockId(), items: block.items.map(reid) };
  return { ...structuredClone(block), id: newBlockId() };
}

const insertAt = (list: Block[], index: number, blocks: Block[]) => {
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), ...blocks, ...list.slice(at)];
};

export function updateBlock(items: Block[], id: string, change: (block: Block) => Block): Block[] {
  const found = locate(items, id);
  if (!found) return items;
  return editList(items, ownerOf(found), (list) =>
    list.map((block) => (block.id === id ? change(block) : block)),
  );
}

export function insertBlocks(
  items: Block[],
  owner: Owner,
  index: number,
  blocks: Block[],
): EditResult {
  if (blocks.length === 0) return unchanged(items);
  if (owner !== null && findBlock(items, owner)?.t !== "group") return unchanged(items);
  const next = editList(items, owner, (list) => insertAt(list, index, blocks));
  return commit(items, next, blocks[0]!.id);
}

// `index` est compté dans la liste d'arrivée AVANT le retrait du bloc (comme le glisser de la
// maquette) : dans la même liste, au-delà de sa place, il recule d'un cran.
export function moveBlock(items: Block[], id: string, owner: Owner, index: number): EditResult {
  const from = locate(items, id);
  if (!from) return unchanged(items);
  const block = from.list[from.index]!;
  if (owner !== null) {
    if (owner === id) return unchanged(items);
    if (block.t === "group" && findBlock(block.items, owner)) return unchanged(items);
    if (findBlock(items, owner)?.t !== "group") return unchanged(items);
  }
  const sameList = ownerOf(from) === owner;
  const at = sameList && from.index < index ? index - 1 : index;
  if (sameList && at === from.index) return unchanged(items);
  const without = editList(items, ownerOf(from), (list) => list.filter((item) => item.id !== id));
  const placed = editList(without, owner, (list) => insertAt(list, at, [block]));
  return commit(items, pruneEmpty(placed), id);
}

export function duplicateBlock(items: Block[], id: string): EditResult {
  const found = locate(items, id);
  if (!found) return unchanged(items);
  const copy = reid(found.list[found.index]!);
  const next = editList(items, ownerOf(found), (list) => insertAt(list, found.index + 1, [copy]));
  return commit(items, next, copy.id);
}

export function wrapInRepeat(items: Block[], id: string, times = 2): EditResult {
  const found = locate(items, id);
  if (!found) return unchanged(items);
  const wrapper: Group = {
    id: newBlockId(),
    t: "group",
    format: "repeat",
    times,
    items: [found.list[found.index]!],
  };
  const next = editList(items, ownerOf(found), (list) =>
    list.map((block) => (block.id === id ? wrapper : block)),
  );
  return commit(items, next, wrapper.id);
}

// Dans un superset, les séries deviennent des tours : chaque exercice garde une seule série (sa
// première série normale) et le repos passe au groupe.
function oneSet(exercise: Exercise): Exercise {
  const { restSec: _restSec, ...rest } = exercise;
  const first = exercise.sets.find((set) => set.type === "normal") ?? exercise.sets[0]!;
  return { ...rest, sets: [first] };
}

export function supersetWithNext(items: Block[], id: string): EditResult {
  const found = locate(items, id);
  if (!found) return unchanged(items);
  const block = found.list[found.index]!;
  const next = found.list[found.index + 1];
  if (block.t !== "exercise" || !next) return unchanged(items);
  if (next.t === "group" && next.format === "superset") {
    const joined: Group = { ...next, items: [oneSet(block), ...next.items] };
    const result = editList(items, ownerOf(found), (list) =>
      list.filter((item) => item.id !== id).map((item) => (item.id === next.id ? joined : item)),
    );
    return commit(items, result, next.id);
  }
  if (next.t !== "exercise") return unchanged(items);
  const normal = block.sets.filter((set) => set.type === "normal").length;
  const superset: Group = {
    id: newBlockId(),
    t: "group",
    format: "superset",
    times: normal || 3,
    ...(block.restSec !== undefined ? { restSec: block.restSec } : {}),
    items: [oneSet(block), oneSet(next)],
  };
  const result = editList(items, ownerOf(found), (list) => [
    ...list.slice(0, found.index),
    superset,
    ...list.slice(found.index + 2),
  ]);
  return commit(items, result, superset.id);
}

// « Défaire » : le contenu du groupe prend sa place.
export function ungroup(items: Block[], id: string): EditResult {
  const found = locate(items, id);
  const block = found?.list[found.index];
  if (!found || block?.t !== "group") return unchanged(items);
  const next = editList(items, ownerOf(found), (list) =>
    list.flatMap((item) => (item.id === id ? block.items : [item])),
  );
  return commit(items, next, block.items[0]?.id);
}

// « Sortir du bloc » : juste après son groupe ; un groupe vidé disparaît.
export function unwrap(items: Block[], id: string): EditResult {
  const found = locate(items, id);
  if (!found?.parent) return unchanged(items);
  const parentId = found.parent.id;
  const parentAt = locate(items, parentId)!;
  const block = found.list[found.index]!;
  const removed = editList(items, parentId, (list) => list.filter((item) => item.id !== id));
  const placed = editList(removed, ownerOf(parentAt), (list) =>
    insertAt(list, list.findIndex((item) => item.id === parentId) + 1, [block]),
  );
  return commit(items, pruneEmpty(placed), id);
}

function swap(items: Block[], id: string, step: -1 | 1): EditResult {
  const found = locate(items, id);
  if (!found) return unchanged(items);
  const other = found.index + step;
  if (other < 0 || other >= found.list.length) return unchanged(items);
  const next = editList(items, ownerOf(found), (list) => {
    const copy = [...list];
    [copy[found.index], copy[other]] = [copy[other]!, copy[found.index]!];
    return copy;
  });
  return { items: next, changed: true, focusId: id };
}

export const moveUp = (items: Block[], id: string) => swap(items, id, -1);
export const moveDown = (items: Block[], id: string) => swap(items, id, 1);

export function toggleSkipLastRest(items: Block[], id: string): EditResult {
  if (findBlock(items, id)?.t !== "group") return unchanged(items);
  const next = updateBlock(items, id, (block) => {
    if (block.t !== "group") return block;
    if (!block.skipLastRest) return { ...block, skipLastRest: true };
    const { skipLastRest: _skip, ...rest } = block;
    return rest;
  });
  return { items: next, changed: true, focusId: id };
}

// « Ranger en blocs » : les blocs lus prennent la place du texte, au même endroit.
export function replaceBlock(items: Block[], id: string, blocks: Block[]): EditResult {
  const found = locate(items, id);
  if (!found || blocks.length === 0) return unchanged(items);
  const next = editList(items, ownerOf(found), (list) =>
    list.flatMap((item) => (item.id === id ? blocks : [item])),
  );
  return commit(items, next, blocks[0]!.id);
}

export function removeBlock(items: Block[], id: string): EditResult {
  const found = locate(items, id);
  if (!found) return unchanged(items);
  const removed = editList(items, ownerOf(found), (list) => list.filter((item) => item.id !== id));
  return { items: pruneEmpty(removed), changed: true };
}
