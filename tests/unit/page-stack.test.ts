import { describe, expect, it } from "vitest";

import { arrive, backTarget, STACK_LIMIT } from "@/components/layout/page-stack";

const LIST = "/coach/o/org/programmes?onglet=modeles-programme";
const COORY = "/coach/o/org/programmes/modeles/coory-1";
const COPY = "/coach/o/org/programmes/modeles/copie-1";

// Une suite de pages ouvertes par des liens : chaque arrivée empile la page quittée.
function walk(pages: string[]): string[] {
  let stack: string[] = [];
  for (let i = 1; i < pages.length; i += 1) {
    stack = arrive(stack, {
      left: pages[i - 1] ?? null,
      arrived: pages[i]!,
      replaced: false,
    }).stack;
  }
  return stack;
}

describe("arrive", () => {
  it("empile la page quittée et dit qu'elle est juste avant dans l'historique", () => {
    expect(arrive([], { left: "/a", arrived: "/b", replaced: false })).toEqual({
      stack: ["/a"],
      adjacent: true,
    });
  });

  it("A → B → A ne boucle plus : revenir sur A coupe la pile avant elle", () => {
    const stack = walk(["/a", "/b", "/a"]);
    expect(stack).toEqual([]);
    expect(backTarget(stack, "/a")).toBeNull();
  });

  it("A → B → C, retour sur B : la pile redevient [A], et B n'est plus juste après A", () => {
    const onC = walk(["/a", "/b", "/c"]);
    expect(onC).toEqual(["/a", "/b"]);
    const back = arrive(onC, { left: "/c", arrived: "/b", replaced: false });
    expect(back).toEqual({ stack: ["/a"], adjacent: false });
  });

  it("liste → modèle Coory → copie qui le remplace : le retour de la copie mène à la liste", () => {
    const onCoory = walk([LIST, COORY]);
    const onCopy = arrive(onCoory, { left: COORY, arrived: COPY, replaced: true });
    expect(onCopy).toEqual({ stack: [LIST], adjacent: true });
    expect(backTarget(onCopy.stack, COPY)).toBe(LIST);
  });

  it("compare les pages par leur chemin, sans la partie « ?… »", () => {
    const stack = walk(["/fiche?onglet=agenda", "/programme", "/fiche?onglet=profil"]);
    expect(stack).toEqual([]);
  });

  it("geste de retour vers une page absente de la pile : rien n'est empilé (relecture finale, I1)", () => {
    // Programmes → Départ → « Commencer » (brouillon P) → geste de retour sur le Départ.
    const programmes = "/programmes";
    const depart = "/programmes/nouveau";
    const onP = walk([programmes, depart, "/programmes/p"]);
    expect(onP).toEqual([programmes]);
    const back = arrive(onP, {
      left: "/programmes/p",
      arrived: depart,
      replaced: false,
      popped: true,
    });
    expect(back).toEqual({ stack: [programmes], adjacent: false });
    // « Commencer » à nouveau : la flèche du nouveau brouillon mène à Programmes, pas à P.
    const onP2 = arrive(back.stack, { left: depart, arrived: "/programmes/p2", replaced: false });
    expect(backTarget(onP2.stack, "/programmes/p2")).toBe(programmes);
  });

  it("n'empile jamais une page de création", () => {
    expect(arrive([], { left: "/programmes/nouveau", arrived: "/p", replaced: false })).toEqual({
      stack: [],
      adjacent: false,
    });
    expect(
      arrive(["/a"], { left: "/sportifs/s/nouveau-programme", arrived: "/p", replaced: false }),
    ).toEqual({ stack: ["/a"], adjacent: false });
  });

  it("n'empile pas une page de même chemin (changement d'onglet), ni une page absente", () => {
    expect(arrive(["/a"], { left: "/b?x=1", arrived: "/b?x=2", replaced: false })).toEqual({
      stack: ["/a"],
      adjacent: false,
    });
    expect(arrive([], { left: null, arrived: "/b", replaced: false })).toEqual({
      stack: [],
      adjacent: false,
    });
  });

  it(`garde les ${STACK_LIMIT} dernières pages`, () => {
    const pages = Array.from({ length: STACK_LIMIT + 5 }, (_, i) => `/p${i}`);
    const stack = walk(pages);
    expect(stack).toHaveLength(STACK_LIMIT);
    expect(stack.at(-1)).toBe(`/p${STACK_LIMIT + 3}`);
  });
});

describe("backTarget", () => {
  it("rend le haut de la pile", () => {
    expect(backTarget(["/a", "/b?onglet=agenda"], "/c")).toBe("/b?onglet=agenda");
  });

  it("rien si la pile est vide, ou si le haut est la page elle-même ou une de ses sous-pages", () => {
    expect(backTarget([], "/c")).toBeNull();
    expect(backTarget(["/c?onglet=x"], "/c")).toBeNull();
    expect(backTarget(["/c/seances/1"], "/c")).toBeNull();
  });
});
