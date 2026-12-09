import { describe, expect, it } from "vitest";

import { pdfBook, type CoverPage, type FichePage, type WeekPage } from "@/domain/training/pdf/book";

import { bigForce, book, easyRun, on, week } from "./pdf-book-fixtures";

// La découpe A4 (tranche 6) : une semaine trop chargée continue sur « Semaine N (suite) », jamais au
// milieu d'un jour ; les numéros du sommaire restent justes.
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const heavyWeek = (index: number) =>
  week(
    index,
    DAYS.flatMap((day) => [
      on(bigForce(`${index}-${day}-a`, 6), day),
      on(bigForce(`${index}-${day}-b`, 6), day),
    ]),
  );
const weekPages = (pages: ReturnType<typeof pdfBook>["pages"]) =>
  pages.filter((page): page is WeekPage => page.kind === "week");

describe("découpe A4", () => {
  it("une semaine chargée continue sur « (suite) », sans couper un jour", () => {
    const pdf = pdfBook(book({ weeks: [heavyWeek(1), week(2, [on(easyRun("e"), "mon")])] }), "a4");
    const pages = weekPages(pdf.pages);
    const first = pages.filter((page) => page.week === 1);
    expect(first.length).toBeGreaterThan(1);
    expect(first[0]?.heading).toBe("Semaine 1");
    expect(first[1]?.heading).toBe("Semaine 1 (suite)");
    expect(first[1]?.anchor).toBe("week-1-2");
    // Chaque jour est entier sur une seule feuille.
    const seen = first.flatMap((page) => page.days.map((day) => day.key));
    expect(seen).toEqual([...DAYS]);
    first.forEach((page) => page.days.forEach((day) => expect(day.sessions).toHaveLength(2)));
    // Le sommaire pointe vers la vraie page de la semaine 2.
    const cover = pdf.pages[0] as CoverPage;
    const second = pages.find((page) => page.week === 2)!;
    expect(cover.weeks[1]?.page).toBe(second.number);
  });

  it("le téléphone garde une page par semaine", () => {
    const pdf = pdfBook(book({ weeks: [heavyWeek(1)] }), "phone");
    expect(weekPages(pdf.pages)).toHaveLength(1);
  });

  it("un jour plus haut qu'une feuille reste seul sur ses feuilles", () => {
    const giant = week(1, [
      on(easyRun("x"), "mon"),
      ...[1, 2, 3, 4, 5, 6].map((n) => on(bigForce(`g${n}`, 5), "tue")),
      on(easyRun("y"), "wed"),
    ]);
    const pages = weekPages(pdfBook(book({ weeks: [giant] }), "a4").pages);
    const tuesday = pages.filter((page) => page.days.some((day) => day.key === "tue"));
    expect(tuesday.length).toBeGreaterThan(1);
    tuesday.forEach((page) => expect(page.days.map((day) => day.key)).toEqual(["tue"]));
    const titles = tuesday.flatMap((page) =>
      page.days.flatMap((day) => day.sessions.map((s) => s.key)),
    );
    expect(titles).toEqual(["g1", "g2", "g3", "g4", "g5", "g6"]);
  });

  it("les numéros de page se suivent", () => {
    const pdf = pdfBook(book({ weeks: [heavyWeek(1), heavyWeek(2)] }), "a4");
    expect(pdf.pages.map((page) => page.number)).toEqual(pdf.pages.map((_, i) => i + 1));
  });

  // Trente séances de force aux titres différents : trente fiches, plus que n'en tient une feuille.
  const manyFiches = () =>
    book({
      weeks: [
        week(
          1,
          Array.from({ length: 30 }, (_, i) =>
            on(bigForce(`f${i}`, 1, `Force numéro ${i + 1}`), DAYS[i % 7]!),
          ),
        ),
      ],
    });

  it("un long sommaire continue sur « Sommaire (suite) », sans perdre une ligne", () => {
    const pdf = pdfBook(manyFiches(), "a4");
    const covers = pdf.pages.filter((page): page is CoverPage => page.kind === "cover");
    expect(covers.length).toBeGreaterThan(1);
    expect(covers[0]).toMatchObject({ anchor: "toc", continued: false });
    expect(covers[1]).toMatchObject({
      anchor: "toc-2",
      continued: true,
      caption: "Sommaire (suite)",
    });
    const fiches = covers.flatMap((cover) => cover.fiches);
    expect(fiches).toHaveLength(31);
    expect(covers.flatMap((cover) => cover.weeks)).toHaveLength(1);
    // La semaine 1 vient après toutes les feuilles du sommaire.
    expect(covers.flatMap((cover) => cover.weeks)[0]?.page).toBe(covers.length + 1);
    // Au téléphone, le sommaire tient sur une page qui s'allonge.
    expect(
      pdfBook(manyFiches(), "phone").pages.filter((page) => page.kind === "cover"),
    ).toHaveLength(1);
  });

  // Relecture finale de la tranche 6 (M1) : l'ancre de la suite d'une fiche ne doit jamais être celle
  // d'une autre fiche (« Muscu » coupée en deux et « Muscu 2 ») : sommaire et liens iraient au mauvais
  // endroit.
  it("la suite d'une fiche n'emprunte pas l'ancre d'une autre fiche", () => {
    const text = Array.from(
      { length: 120 },
      (_, i) => `Consigne numéro ${i + 1} : reste gainé.`,
    ).join("\n");
    const pdf = pdfBook(
      book({
        fiches: {
          off: [],
          mine: [
            { id: "long", title: "Mes consignes", text, on: true },
            { id: "long-2", title: "Autres consignes", text: "Boire.", on: true },
          ],
        },
      }),
      "a4",
    );
    const anchors = pdf.pages.flatMap((page) =>
      page.kind === "fiches" ? page.anchors : [page.anchor],
    );
    expect(new Set(anchors).size).toBe(anchors.length);
    const other = pdf.pages.find(
      (page) =>
        (page.kind === "fiche" && page.fiche.key === "mine-long-2") ||
        (page.kind === "fiches" && page.fiches.some((fiche) => fiche.key === "mine-long-2")),
    )!;
    const cover = pdf.pages[0] as CoverPage;
    expect(cover.fiches.find((row) => row.anchor === "fiche-mine-long-2")?.page).toBe(other.number);
  });

  it("une fiche plus haute qu'une feuille continue sur « (suite) », seule sur ses feuilles", () => {
    const text = Array.from(
      { length: 120 },
      (_, i) => `Consigne numéro ${i + 1} : reste gainé.`,
    ).join("\n");
    const input = book({
      fiches: { off: [], mine: [{ id: "long", title: "Mes consignes", text, on: true }] },
    });
    const pdf = pdfBook(input, "a4");
    const sheets = pdf.pages.filter(
      (page): page is FichePage => page.kind === "fiche" && page.fiche.key === "mine-long",
    );
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets[0]).toMatchObject({ anchor: "fiche-mine-long", continued: false });
    expect(sheets[1]).toMatchObject({ anchor: "fiche-mine-long.2", continued: true });
    // Aucune ligne perdue ni répétée.
    const lines = sheets.flatMap((page) =>
      page.blocks.flatMap((block) => (block.kind === "para" ? block.lines : [])),
    );
    expect(lines).toHaveLength(120);
    expect(new Set(lines).size).toBe(120);
    // Au téléphone, une seule page.
    const phone = pdfBook(input, "phone").pages.filter(
      (page) => page.kind === "fiche" && page.fiche.key === "mine-long",
    );
    expect(phone).toHaveLength(1);
  });

  it("des hauteurs majorées rangent les semaines sur plus de feuilles", () => {
    const input = book({ weeks: [heavyWeek(1)] });
    const normal = pdfBook(input, "a4").pages.length;
    expect(pdfBook(input, "a4", { scale: 1.6 }).pages.length).toBeGreaterThan(normal);
  });

  it("une séance plus haute qu'une feuille continue sur la suivante, coupée entre ses cartes", () => {
    const pdf = pdfBook(book({ weeks: [week(1, [on(bigForce("x", 40), "mon")])] }), "a4");
    const pages = weekPages(pdf.pages);
    expect(pages.length).toBeGreaterThan(1);
    const parts = pages.flatMap((page) => page.days.flatMap((day) => day.sessions));
    expect(parts[0]?.title).toBe("Force x");
    expect(parts.slice(1).every((part) => part.title === "Force x (suite)")).toBe(true);
    // Chaque morceau est seul sur sa feuille ; aucune carte perdue ni répétée.
    pages.forEach((page) => expect(page.days.flatMap((day) => day.sessions)).toHaveLength(1));
    expect(parts.flatMap((part) => part.cards)).toHaveLength(40);
    // Le total en tête, le renvoi vers la fiche à la fin.
    expect(parts[0]?.total).not.toBe("");
    expect(parts.slice(1).every((part) => part.total === "")).toBe(true);
    expect(parts.slice(0, -1).every((part) => part.link === null)).toBe(true);
    expect(parts.at(-1)?.link?.anchor).toBe("fiche-force-force-x");
  });
});
