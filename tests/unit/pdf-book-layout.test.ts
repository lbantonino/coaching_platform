import { describe, expect, it } from "vitest";

import { pdfBook, type CoverPage, type WeekPage } from "@/domain/training/pdf/book";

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
      ...[1, 2, 3, 4].map((n) => on(bigForce(`g${n}`, 14), "tue")),
      on(easyRun("y"), "wed"),
    ]);
    const pages = weekPages(pdfBook(book({ weeks: [giant] }), "a4").pages);
    const tuesday = pages.filter((page) => page.days.some((day) => day.key === "tue"));
    expect(tuesday.length).toBeGreaterThan(1);
    tuesday.forEach((page) => expect(page.days.map((day) => day.key)).toEqual(["tue"]));
    const titles = tuesday.flatMap((page) =>
      page.days.flatMap((day) => day.sessions.map((s) => s.key)),
    );
    expect(titles).toEqual(["g1", "g2", "g3", "g4"]);
  });

  it("les numéros de page se suivent", () => {
    const pdf = pdfBook(book({ weeks: [heavyWeek(1), heavyWeek(2)] }), "a4");
    expect(pdf.pages.map((page) => page.number)).toEqual(pdf.pages.map((_, i) => i + 1));
  });
});
