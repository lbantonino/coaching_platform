import { describe, expect, it } from "vitest";

import type { GroupCard } from "@/domain/training/blocks/cards";
import { dayGroups, pdfBook, type CoverPage, type WeekPage } from "@/domain/training/pdf/book";
import { bookSession } from "@/domain/training/pdf/book-session";

import { book, easyRun, force, intervals, on, week } from "./pdf-book-fixtures";

// Le livre du PDF (tranche 6, maquette v18) : sommaire, une page par semaine, jours et séances.

const NB = " ";

describe("bookSession", () => {
  it("étiquette de la discipline, titre et total « ≈ 70 min · 11,8 km »", () => {
    const view = bookSession(intervals("s"), {});
    expect(view.tag).toBe("RUNNING");
    expect(view.tone).toBe("running");
    expect(view.title).toBe("Fractionné 300 m");
    expect(view.total).toMatch(/^≈ 70 min · \d+,\d km$/);
  });

  it("la musculation : la durée seule, sans kilomètres", () => {
    expect(bookSession(force("s"), {}).total).toBe("≈ 24 min");
    expect(bookSession(force("s"), {}).tone).toBe("strength");
  });

  it("le moment et l'heure devant le sport", () => {
    const view = bookSession(
      { ...easyRun("s"), moment: "morning", time: "07:30" },
      { showMoment: true },
    );
    expect(view.tag).toBe("MATIN · RUNNING · 07:30");
  });

  it("« ≈ 3,2 km en tout » sous un Répéter ×8 de 300 m + 100 m", () => {
    const view = bookSession(intervals("s"), {});
    const group = view.cards.find((card): card is GroupCard => card.kind === "group");
    expect(group?.aside).toBe("×8");
    expect(group?.sub).toContain("≈ 3,2 km en tout");
  });

  it("un autre sport s'écrit en gris, avec son nom", () => {
    const view = bookSession(
      { ...easyRun("s"), content: { ...easyRun("s").content, sport: "cycling" } },
      {},
    );
    expect(view.tag).toBe("VÉLO");
    expect(view.tone).toBe("other");
  });
});

describe("dayGroups", () => {
  it("jours fixes : « Lundi », « 30 novembre », boîte « 30 » / « NOV. »", () => {
    const days = dayGroups(week(1, [on(easyRun("a"), "mon"), on(force("b"), "mon")]), "2026-11-30");
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({
      name: "Lundi",
      date: "30 novembre",
      box: { top: "30", bottom: "NOV." },
    });
    expect(days[0]?.sessions).toHaveLength(2);
  });

  it("dans l'ordre : « Séance 2 »", () => {
    const days = dayGroups(week(1, [easyRun("a"), force("b")], { fixed: false }), "2026-11-30");
    expect(days.map((day) => day.name)).toEqual(["Séance 1", "Séance 2"]);
    expect(days[1]?.box).toEqual({ top: "2", bottom: "" });
    expect(days[1]?.date).toBeNull();
  });

  it("modèle sans dates : « Mardi », sans date", () => {
    const days = dayGroups(week(1, [on(easyRun("a"), "tue")]), null);
    expect(days[0]).toMatchObject({ name: "Mardi", date: null, box: { top: "MAR.", bottom: "" } });
  });

  it("une séance sans contenu écrit n'apparaît pas", () => {
    const empty = { ...easyRun("v"), content: { ...easyRun("v").content, items: [] } };
    const days = dayGroups(week(1, [on(empty, "mon"), on(easyRun("a"), "tue")]), "2026-11-30");
    expect(days.map((day) => day.name)).toEqual(["Mardi"]);
  });
});

describe("pdfBook : sommaire et semaines (téléphone)", () => {
  it("couverture, sommaire et pages des semaines", () => {
    const pdf = pdfBook(book(), "phone");
    const cover = pdf.pages[0] as CoverPage;
    expect(cover.kind).toBe("cover");
    expect(cover.anchor).toBe("toc");
    expect(cover.title).toBe("Prépa 10 km");
    expect(cover.lead).toBe(
      "Inès Martin · 2 semaines, du 30 novembre au 13 décembre 2026. 3 séances par semaine, jours fixes.",
    );
    expect(cover.weeks).toEqual([
      expect.objectContaining({ title: "Semaine 1", sub: "Reprise", page: 2, anchor: "week-1" }),
      expect.objectContaining({ title: "Semaine 2", sub: "7 déc. au 13 déc.", page: 3 }),
    ]);
    // Puis les fiches (musculation, Repères) après les semaines.
    expect(pdf.pages.slice(0, 3).map((page) => page.number)).toEqual([1, 2, 3]);
    expect(pdf.header).toEqual({ left: "Prépa 10 km", right: "Inès Martin" });
  });

  it("page de semaine : titre, dates, repos des autres jours", () => {
    const page = pdfBook(book(), "phone").pages[1] as WeekPage;
    expect(page.kind).toBe("week");
    expect(page.heading).toBe("Semaine 1 · Reprise");
    expect(page.sub).toBe("30 nov. au 6 déc.");
    expect(page.restLine).toBe("Les autres jours : repos.");
    expect(page.days.map((day) => day.name)).toEqual(["Lundi", "Mercredi", "Samedi"]);
  });

  it("semaine dans l'ordre, semaine allégée, semaine vide", () => {
    const pdf = pdfBook(
      book({
        weeks: [week(1, [easyRun("a"), force("b")], { fixed: false, light: true }), week(2, [])],
      }),
      "phone",
    );
    const first = pdf.pages[1] as WeekPage;
    expect(first.sub).toBe("30 nov. au 6 déc. · semaine allégée");
    expect(first.restLine).toBe("2 séances à faire dans l'ordre, les jours qui t'arrangent.");
    const empty = pdf.pages[2] as WeekPage;
    expect(empty.days).toEqual([]);
    expect(empty.empty).toBe(true);
    expect((pdf.pages[0] as CoverPage).lead).toContain("à faire dans l'ordre");
  });

  it("modèle sans sportif ni dates", () => {
    const pdf = pdfBook(book({ athleteName: null, startDate: null, version: null }), "phone");
    const cover = pdf.pages[0] as CoverPage;
    expect(cover.lead).toBe("2 semaines. 3 séances par semaine, jours fixes.");
    expect(cover.weeks[1]?.sub).toBe("");
    expect(pdf.header.right).toBe("Modèle sans sportif");
    expect((pdf.pages[2] as WeekPage).sub).toBe("");
    expect(pdf.fileName).toBe("Aperçu - Prépa 10 km - téléphone.pdf");
  });

  it("nom du fichier de la version publiée", () => {
    expect(pdfBook(book(), "phone").fileName).toBe(
      "Programme - Prépa 10 km - Inès Martin - v2 - téléphone.pdf",
    );
    expect(pdfBook(book(), "a4").fileName).toBe(
      "Programme - Prépa 10 km - Inès Martin - v2 - A4.pdf",
    );
  });

  it("un programme sans aucune séance écrite se construit quand même", () => {
    const pdf = pdfBook(book({ weeks: [week(1, [])] }), "phone");
    // La couverture, la semaine de repos et les Repères ; aucune fiche vide.
    expect(pdf.pages.map((page) => page.kind)).toEqual(["cover", "week", "fiche"]);
    expect((pdf.pages[1] as WeekPage).empty).toBe(true);
  });
});
