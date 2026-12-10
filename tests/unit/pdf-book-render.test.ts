import { describe, expect, it } from "vitest";

import { pdfBook, type BookFormat } from "@/domain/training/pdf/book";
import { pdfPageCount, renderBook, renderBookPdf } from "@/features/programs/pdf/book-pdf";

import {
  bigForce,
  book,
  easyRun,
  force,
  hyroxSession,
  intervals,
  on,
  week,
} from "./pdf-book-fixtures";

// Rendu RÉEL du livre par React-PDF (police intégrée) : un vrai PDF, aux tailles de chaque format,
// avec EXACTEMENT les pages du livre (une estimation de hauteur trop courte ferait déborder une feuille
// A4 et décalerait tous les « p. N » du sommaire), des liens internes et des signets.
const pagesOf = (pdf: Buffer) => {
  const raw = pdf.toString("latin1");
  const boxes = [...raw.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(([, w, h]) => [
    Math.round(Number(w)),
    Math.round(Number(h)),
  ]);
  return {
    raw,
    count: (raw.match(/\/Type \/Page\b/g) ?? []).length,
    boxes,
    links: (raw.match(/\/Subtype \/Link/g) ?? []).length,
    outlines: raw.includes("/Outlines"),
  };
};

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const program = () =>
  book({
    weeks: Array.from({ length: 4 }, (_, i) =>
      week(
        i + 1,
        [
          on(easyRun(`w${i}-a`), "mon"),
          on(force(`w${i}-b`), "wed"),
          on(intervals(`w${i}-c`), "thu"),
          on(hyroxSession(`w${i}-d`), "sat"),
          on({ ...easyRun(`w${i}-e`), moment: "evening" }, "sat"),
        ],
        { name: i === 0 ? "Reprise" : null, light: i === 3 },
      ),
    ),
    fiches: {
      off: [],
      mine: [
        {
          id: "a1",
          title: "Avant chaque séance",
          text: "- Mobilité\n- 10 min de footing",
          on: true,
        },
      ],
    },
  });

async function rendered(format: BookFormat, input = program()) {
  const model = pdfBook(input, format);
  const pdf = await renderBookPdf(model, format, "Coach Test");
  return { model, pdf, pages: pagesOf(pdf) };
}

describe("rendu du livre PDF", () => {
  it("téléphone : 360 pt de large, une page par page du livre, liens et signets", async () => {
    const { model, pdf, pages } = await rendered("phone");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pages.count).toBe(model.pages.length);
    expect(pages.boxes.every(([width]) => width === 360)).toBe(true);
    expect(pages.outlines).toBe(true);
    expect(pages.links).toBeGreaterThan(model.pages.length);
    for (const name of ["toc", "week-1", "week-4", "fiche-hyrox", "fiche-reperes", "fiche-mine-a1"])
      expect(pages.raw.includes(`(${name})`), name).toBe(true);
  }, 30_000);

  it("A4 : 595 × 842, fiches côte à côte, exactement les feuilles prévues", async () => {
    const { model, pages } = await rendered("a4");
    expect(pages.count).toBe(model.pages.length);
    expect(pages.boxes.every(([width, height]) => width === 595 && height === 842)).toBe(true);
    expect(pages.raw.includes("(fiche-force-force-et-gainage)")).toBe(true);
  }, 30_000);

  it("A4 : une semaine très chargée et un jour géant ne débordent jamais", async () => {
    const heavy = week(
      1,
      DAYS.flatMap((day) => [on(bigForce(`${day}-a`, 7), day), on(bigForce(`${day}-b`, 5), day)]),
    );
    const giant = week(
      2,
      [1, 2, 3, 4].map((n) => on(bigForce(`g${n}`, 12), "tue")),
    );
    const huge = week(3, [on(bigForce("x", 40), "wed")]);
    const { model, pages } = await rendered("a4", book({ weeks: [heavy, giant, huge] }));
    expect(pages.count).toBe(model.pages.length);
  }, 60_000);

  it("A4 : un long sommaire et une longue fiche tiennent sur exactement les feuilles prévues", async () => {
    const many = week(
      1,
      Array.from({ length: 30 }, (_, i) =>
        on(bigForce(`f${i}`, 1, `Force numéro ${i + 1}`), DAYS[i % 7]!),
      ),
    );
    const text = Array.from({ length: 120 }, (_, i) => `Consigne ${i + 1} : reste gainé.`).join(
      "\n",
    );
    const input = book({
      weeks: [many],
      fiches: { off: [], mine: [{ id: "long", title: "Mes consignes", text, on: true }] },
    });
    const { model, pages } = await rendered("a4", input);
    expect(pages.count).toBe(model.pages.length);
  }, 60_000);

  it("si une feuille déborde au rendu, renderBook recommence avec des hauteurs majorées", async () => {
    const input = book({
      weeks: [
        week(
          1,
          DAYS.map((day) => on(bigForce(day, 4), day)),
        ),
      ],
    });
    // Des hauteurs divisées par deux font déborder les feuilles : le second essai (× 1) est juste.
    const { book: model, pdf, scale } = await renderBook(input, "a4", "Coach Test", [0.5, 1]);
    expect(scale).toBe(1);
    expect(pdfPageCount(pdf)).toBe(model.pages.length);
  }, 60_000);

  it("un programme sans aucune séance se rend", async () => {
    const { model, pages } = await rendered("phone", book({ weeks: [week(1, [])] }));
    expect(pages.count).toBe(model.pages.length);
  }, 30_000);
  // Toute la table des abréviations (24 mots) : la colonne des explications est large, et la fiche
  // tient sur exactement les pages prévues (lot 1, tâche 8).
  it.each(["phone", "a4"] as const)(
    "%s : une fiche « Abréviations » complète tient sur les pages prévues",
    async (format) => {
      const all =
        "EMOM AMRAP For time Superset Triset SDT BBJ KB DB RPE 7 RIR 2 VMA Z2 FC max 150 bpm FTP 190 W 70 % max 1RM Tempo 3-1-1-0 4:30 /km 2:00 /500 m 1:45 /100 m seuil";
      const input = book({
        weeks: [week(1, [on(easyRun("a"), "mon")])],
        fiches: { off: [], mine: [{ id: "m1", title: "Mots", text: all, on: true }] },
      });
      const { model, pages } = await rendered(format, input);
      const lexicon = model.pages.find(
        (page) => page.kind === "fiche" && page.fiche.kind === "lexique",
      );
      expect(lexicon?.kind === "fiche" ? lexicon.fiche.blocks[0] : null).toMatchObject({
        kind: "table",
      });
      expect(pages.count).toBe(model.pages.length);
    },
    30_000,
  );
});
