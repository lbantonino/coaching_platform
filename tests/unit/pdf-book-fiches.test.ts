import { describe, expect, it } from "vitest";

import {
  pdfBook,
  type CoverPage,
  type FichePage,
  type FichesPage,
  type WeekPage,
} from "@/domain/training/pdf/book";
import {
  allFiches,
  ficheParagraphs,
  type BookFiche,
  type FicheBlock,
} from "@/domain/training/pdf/book-fiches";
import { EMPTY_FICHES } from "@/domain/training/pdf/fiche-settings";

import {
  BENCH,
  bigForce,
  blocks,
  book,
  easyRun,
  force,
  hyroxSession,
  on,
  sdtEmom,
  SQUAT,
  week,
} from "./pdf-book-fixtures";

// Les fiches du PDF (tranche 6, maquette v18) : musculation, Hyrox, fiches du coach, Repères.
const NB = " ";
const reperes = {
  vmaKmh: 16,
  ftpWatts: 190,
  hrMax: 192,
  maxes: [
    { exerciseId: BENCH, name: "Développé couché", kg: 50 },
    { exerciseId: SQUAT, name: "Squat", kg: 85 },
  ],
};
const eight = () =>
  Array.from({ length: 8 }, (_, i) =>
    week(
      i + 1,
      [
        on(easyRun(`w${i}-a`), "mon"),
        on(force(`w${i}-b`, 60 + i * 2.5), "wed"),
        on(hyroxSession(`w${i}-c`), "sat"),
      ],
      { light: i === 3 },
    ),
  );
const fichesOf = (pages: ReturnType<typeof pdfBook>["pages"]): BookFiche[] =>
  pages.flatMap((page) =>
    page.kind === "fiche" ? [page.fiche] : page.kind === "fiches" ? page.fiches : [],
  );
const tables = (fiche: BookFiche) =>
  fiche.blocks.filter(
    (block): block is Extract<FicheBlock, { kind: "table" }> => block.kind === "table",
  );

describe("allFiches", () => {
  it("une fiche par séance de musculation différente, Hyrox, Repères, puis Abréviations", () => {
    const fiches = allFiches(book({ weeks: eight() }));
    // Le footing en Z2 et la charge à « 70 % max » donnent la fiche « Abréviations ».
    expect(fiches.map((fiche) => fiche.key)).toEqual([
      "force-force-et-gainage",
      "hyrox",
      "reperes",
      "abreviations",
    ]);
    expect(fiches[0]).toMatchObject({
      title: "Force et gainage",
      sub: "Musculation : exercices, charges semaine par semaine",
      source: `Exercices et charges, tirés de la séance «${NB}Force et gainage${NB}»`,
      on: true,
    });
    expect(fiches[2]?.source).toBe("Allures, watts et charges d'Inès, tirés de son profil");
  });

  it("les fiches du coach passent avant les Repères ; une coupée reste dans la liste", () => {
    const fiches = allFiches(
      book({
        weeks: eight(),
        fiches: {
          off: ["hyrox"],
          mine: [{ id: "a1", title: "", text: "", on: true }],
        },
      }),
    );
    expect(fiches.map((fiche) => [fiche.key, fiche.on])).toEqual([
      ["force-force-et-gainage", true],
      ["hyrox", false],
      ["mine-a1", true],
      ["reperes", true],
      ["abreviations", true],
    ]);
    expect(fiches[2]?.title).toBe("Fiche sans titre");
  });
});

describe("fiches du livre (téléphone)", () => {
  it("musculation : tableau des exercices et charges semaine par semaine", () => {
    const pdf = pdfBook(book({ weeks: eight(), reperes }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "force")!;
    expect(fiche.lead).toBe("Musculation · ≈ 24 min · 2 exercices");
    const [exercises, charges] = tables(fiche);
    expect(exercises?.head).toEqual(["Exercice", "Séries", "Reps", "Charge", "Repos"]);
    expect(exercises?.rows[0]?.map((cell) => cell.text)).toEqual([
      "Squat",
      "4",
      "8",
      "60 % max (≈ 51 kg)",
      "2 min",
    ]);
    expect(charges?.head).toEqual(["Semaine", "Squat", "Développé couché"]);
    expect(charges?.rows).toHaveLength(8);
    expect(charges?.rows[3]?.[0]?.text).toBe("S4 (allégée)");
    // Le nombre et son unité ne se séparent pas : en demi-largeur A4, la cellule se coupe au « · ».
    expect(charges?.rows[1]?.[1]?.text).toBe(`62,5${NB}% · 53${NB}kg`);
  });

  it("sans sportif : les charges restent en % du max", () => {
    const pdf = pdfBook(book({ weeks: eight(), athleteName: null, version: null }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "force")!;
    expect(fiche.blocks).toContainEqual({
      kind: "kicker",
      text: "Charges semaine par semaine (en % du max)",
    });
    expect(tables(fiche)[1]?.rows[0]?.[1]?.text).toBe(`60${NB}%`);
  });

  it("Hyrox : stations, volumes et charges officiels, catégorie par défaut", () => {
    const pdf = pdfBook(book({ weeks: eight(), reperes }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "hyrox")!;
    expect(fiche.lead).toBe(
      "Stations dans l'ordre de la course · catégorie Open Femmes (par défaut)",
    );
    const rows = tables(fiche)[0]!.rows.map((row) => row.map((cell) => cell.text));
    expect(rows[1]).toEqual(["Sled push", "4 × 12,5 m", "102 kg"]);
    expect(rows[5]).toEqual(["Farmers carry", "200 m", "2 × 16 kg"]);
    expect(rows[7]).toEqual(["Wall balls", "100 répétitions", "4 kg"]);
    expect(fiche.blocks).toContainEqual({
      kind: "para",
      lines: ["8 × 1 km, à l'allure Hyrox (86 % VMA, ≈ 4:22 /km)."],
    });
  });

  it("Hyrox : la catégorie fixée dans une séance l'emporte", () => {
    const weeks = [week(1, [on(hyroxSession("h", { hyroxDivision: "men_pro" }), "sat")])];
    const pdf = pdfBook(book({ weeks, hyroxDivision: "women_open" }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "hyrox")!;
    expect(fiche.lead).toBe(
      `Stations dans l'ordre de la course · catégorie Pro Hommes, fixée dans «${NB}Simulation Hyrox${NB}»`,
    );
    expect(tables(fiche)[0]!.rows[1]?.[2]?.text).toBe("202 kg");
  });

  // Relecture finale de la tranche 6 (I1) : la fiche lit la catégorie et le sexe figés avec les
  // repères, ceux qui ont servi aux charges des cartes (objectif, sinon catégorie du sportif).
  it("Hyrox : la catégorie figée du sportif, celle des cartes", () => {
    const frozen = { ...reperes, hyroxDivision: "men_open" as const, sex: "male" as const };
    const pdf = pdfBook(book({ weeks: eight(), reperes: frozen }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "hyrox")!;
    expect(fiche.lead).toBe("Stations dans l'ordre de la course · catégorie Open Hommes");
    expect(tables(fiche)[0]!.rows[1]?.[2]?.text).toBe("152 kg");
  });

  it("Hyrox : en Relais, les charges suivent le sexe du sportif", () => {
    const frozen = { ...reperes, hyroxDivision: "relay" as const, sex: "female" as const };
    const pdf = pdfBook(book({ weeks: eight(), reperes: frozen }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "hyrox")!;
    expect(fiche.lead).toBe("Stations dans l'ordre de la course · catégorie Relais");
    expect(tables(fiche)[0]!.rows[1]?.[2]?.text).toBe("102 kg");
  });

  it("Repères : allures, watts et charges", () => {
    const pdf = pdfBook(book({ weeks: eight(), reperes }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "reperes")!;
    expect(fiche.lead).toBe("Les valeurs d'Inès Martin, telles que publiées.");
    const [run, bike, lifts] = tables(fiche);
    expect(run?.rows[1]?.map((cell) => cell.text)).toEqual(["Zone 2", "70 % VMA", "5:21 /km"]);
    expect(bike?.rows[1]?.map((cell) => cell.text)).toEqual(["Zone 2", "65 % FTP", "125 W"]);
    expect(lifts?.rows[1]?.map((cell) => cell.text)).toEqual([
      "Squat",
      "85 kg",
      "50 · 60 · 67,5 kg",
    ]);
    expect(fiche.blocks).toContainEqual({ kind: "kicker", text: "Course · VMA 16 km/h" });
  });

  it("Repères d'un modèle sans sportif", () => {
    const pdf = pdfBook(book({ weeks: eight(), athleteName: null, version: null }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "reperes")!;
    expect(fiche.lead).toBe(
      "Modèle sans sportif : les séances gardent leurs règles (90 % VMA, zone 2, 70 % du max). Les allures, les watts et les charges s'écrivent ici dès qu'un sportif reçoit le programme.",
    );
    expect(tables(fiche)).toEqual([]);
  });

  it("une fiche coupée disparaît, avec son lien sous les séances", () => {
    const on1 = pdfBook(book({ weeks: eight() }), "phone");
    const page = on1.pages.find((item): item is WeekPage => item.kind === "week")!;
    const hyroxEntry = page.days.flatMap((day) => day.sessions).find((s) => s.tone === "hyrox");
    const hyroxPage = on1.pages.find(
      (item) => item.kind === "fiche" && item.fiche.key === "hyrox",
    )!;
    expect(hyroxEntry?.link).toEqual({
      text: `→ Stations et charges dans la fiche «${NB}Hyrox${NB}», p.${NB}${hyroxPage.number}`,
      anchor: "fiche-hyrox",
    });
    const off = pdfBook(book({ weeks: eight(), fiches: { off: ["hyrox"], mine: [] } }), "phone");
    expect(fichesOf(off.pages).map((fiche) => fiche.key)).not.toContain("hyrox");
    const offPage = off.pages.find((item): item is WeekPage => item.kind === "week")!;
    const offEntry = offPage.days.flatMap((day) => day.sessions).find((s) => s.tone === "hyrox");
    expect(offEntry?.link).toBeNull();
  });

  it("le lien d'une séance de musculation mène à sa fiche", () => {
    const pdf = pdfBook(book({ weeks: eight() }), "phone");
    const page = pdf.pages[1] as WeekPage;
    const entry = page.days.flatMap((day) => day.sessions).find((s) => s.tone === "strength");
    const target = pdf.pages.find((item) => item.kind === "fiche" && item.fiche.kind === "force")!;
    expect(entry?.link?.text).toBe(
      `→ Charges semaine par semaine dans la fiche «${NB}Force et gainage${NB}», p.${NB}${target.number}`,
    );
  });

  it("sommaire : les fiches après les semaines, numéros justes, une page par fiche", () => {
    const pdf = pdfBook(
      book({
        weeks: eight(),
        fiches: { off: [], mine: [{ id: "a1", title: "Avant", text: "x", on: true }] },
      }),
      "phone",
    );
    const cover = pdf.pages[0] as CoverPage;
    expect(cover.fiches.map((row) => [row.title, row.page])).toEqual([
      ["Force et gainage", 10],
      ["Hyrox", 11],
      ["Avant", 12],
      ["Repères", 13],
      ["Abréviations", 14],
    ]);
    expect(pdf.pages.filter((page) => page.kind === "fiche")).toHaveLength(5);
  });
});

describe("ficheParagraphs", () => {
  it("puces et paragraphes", () => {
    expect(ficheParagraphs("Avant :\n- 10 min de footing\n• mobilité\n\nPuis la séance.")).toEqual([
      { kind: "para", lines: ["Avant :"] },
      { kind: "list", items: ["10 min de footing", "mobilité"] },
      { kind: "para", lines: ["Puis la séance."] },
    ]);
  });

  // Relecture finale (M7) : une fiche au titre seul n'imprime rien sous son titre.
  it("une fiche sans texte n'a aucun paragraphe", () => {
    expect(ficheParagraphs("  \n ")).toEqual([]);
  });

  it("un texte de 4 000 caractères reste entier", () => {
    const long = "Mot ".repeat(1000).trim();
    expect(ficheParagraphs(long)[0]).toEqual({ kind: "para", lines: [long] });
  });
});

describe("fiches A4", () => {
  it("deux fiches côte à côte par feuille, les Repères puis les Abréviations seules", () => {
    const pdf = pdfBook(
      book({
        weeks: eight(),
        fiches: { ...EMPTY_FICHES, mine: [{ id: "a1", title: "Avant", text: "", on: true }] },
      }),
      "a4",
    );
    const sheets = pdf.pages.filter(
      (page): page is FichePage | FichesPage => page.kind === "fiche" || page.kind === "fiches",
    );
    expect(
      sheets.map((page) =>
        page.kind === "fiches" ? page.fiches.map((fiche) => fiche.key) : [page.fiche.key],
      ),
    ).toEqual([["force-force-et-gainage", "hyrox"], ["mine-a1"], ["reperes"], ["abreviations"]]);
    const cover = pdf.pages[0] as CoverPage;
    expect(cover.fiches.map((row) => row.page)).toEqual([10, 10, 11, 12, 13]);
  });

  it("charges semaine par semaine en A4 : une ligne par exercice, une colonne par semaine", () => {
    const pdf = pdfBook(book({ weeks: eight(), reperes }), "a4");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "force")!;
    const charges = tables(fiche)[1]!;
    expect(charges.head).toEqual(["", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
    expect(charges.rows.map((row) => row[0]?.text)).toEqual(["Squat", "Développé couché"]);
  });

  // Relecture finale de la tranche 6 (I4) : au-delà de 8 semaines, une colonne par semaine devient
  // illisible sur A4 (la fiche peut être en demi-largeur) ; le tableau se coupe en morceaux égaux.
  const weeksOfForce = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      week(i + 1, [on(force(`w${i}-b`, 60 + i * 2.5), "wed")]),
    );
  it("charges en A4 sur 12 semaines : deux tableaux de 6 semaines", () => {
    const pdf = pdfBook(book({ weeks: weeksOfForce(12), reperes }), "a4");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "force")!;
    expect(
      tables(fiche)
        .slice(1)
        .map((table) => table.head.length - 1),
    ).toEqual([6, 6]);
  });

  it("charges en A4 sur 16 semaines : deux tableaux de 8 semaines", () => {
    const pdf = pdfBook(book({ weeks: weeksOfForce(16), reperes }), "a4");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "force")!;
    const charges = tables(fiche).slice(1);
    expect(charges.map((table) => table.head)).toEqual([
      ["", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"],
      ["", "S9", "S10", "S11", "S12", "S13", "S14", "S15", "S16"],
    ]);
    expect(charges[1]!.rows.map((row) => row[0]?.text)).toEqual(["Squat", "Développé couché"]);
  });
});

// Relecture finale de la tranche 6 (I2) : une séance de musculation sans exercice (texte libre, séance
// encore vide, ancienne séance convertie) ne donne ni fiche vide, ni renvoi vers elle.
describe("fiche de musculation sans exercice", () => {
  const textOnly = (key: string) => ({
    ...force(key),
    content: blocks("strength", [{ id: `${key}-t`, t: "text", lines: ["Circuit : 3 tours"] }]),
  });

  it("une séance en texte seul n'a pas de fiche, ni de renvoi", () => {
    const pdf = pdfBook(book({ weeks: [week(1, [on(textOnly("w1-a"), "mon")])] }), "phone");
    expect(fichesOf(pdf.pages).map((fiche) => fiche.kind)).toEqual(["reperes"]);
    const entry = (pdf.pages[1] as WeekPage).days[0]!.sessions[0]!;
    expect(entry.link).toBeNull();
  });

  it("la fiche part de la première séance qui a des exercices", () => {
    const pdf = pdfBook(
      book({
        weeks: [week(1, [on(textOnly("w1-a"), "mon")]), week(2, [on(force("w2-a"), "mon")])],
      }),
      "phone",
    );
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "force")!;
    expect(fiche.blocks[0]).toEqual({ kind: "kicker", text: "Exercices (semaine 2)" });
    expect(tables(fiche)[0]!.rows.map((row) => row[0]!.text)).toEqual([
      "Squat",
      "Développé couché",
    ]);
    const first = (pdf.pages[1] as WeekPage).days[0]!.sessions[0]!;
    expect(first.link).toBeNull();
  });
});

// La fiche « Abréviations » (lot 1, tâche 8) : la dernière, allumée par défaut, seulement si le
// programme écrit au moins une abréviation ou un mot technique de la table.
describe("fiche Abréviations", () => {
  const sdtWeeks = () => [week(1, [on(sdtEmom("a"), "mon")])];
  const plainWeeks = () => [week(1, [on(bigForce("a", 2), "mon")])];

  it("la dernière fiche, après les Repères, allumée par défaut", () => {
    const fiches = allFiches(book({ weeks: sdtWeeks() }));
    expect(fiches.map((fiche) => fiche.key)).toEqual(["force-force", "reperes", "abreviations"]);
    expect(fiches.at(-1)).toMatchObject({
      kind: "lexique",
      title: "Abréviations",
      tone: null,
      on: true,
    });
  });

  it("un programme sans abréviation n'a pas de fiche « Abréviations »", () => {
    const fiches = allFiches(book({ weeks: plainWeeks() }));
    expect(fiches.map((fiche) => fiche.key)).toEqual(["force-force-a", "reperes"]);
    const pdf = pdfBook(book({ weeks: plainWeeks() }), "phone");
    expect(fichesOf(pdf.pages).map((fiche) => fiche.key)).not.toContain("abreviations");
  });

  it('se coupe comme les autres : off: ["abreviations"]', () => {
    const source = book({ weeks: sdtWeeks(), fiches: { off: ["abreviations"], mine: [] } });
    expect(allFiches(source).find((fiche) => fiche.key === "abreviations")?.on).toBe(false);
    const pdf = pdfBook(source, "phone");
    expect(fichesOf(pdf.pages).map((fiche) => fiche.key)).not.toContain("abreviations");
  });

  it("un tableau « Abréviation » / « Ce que ça veut dire », dans l'ordre de la table", () => {
    const pdf = pdfBook(book({ weeks: sdtWeeks() }), "phone");
    const fiche = fichesOf(pdf.pages).find((item) => item.kind === "lexique")!;
    expect(fiche.lead).toBe("Les abréviations et les mots techniques de ce programme, expliqués.");
    const [table] = tables(fiche);
    expect(table?.head).toEqual(["Abréviation", "Ce que ça veut dire"]);
    expect(table?.rows.map((row) => row[0]?.text)).toEqual(["SDT", "EMOM"]);
    expect(table?.rows[0]?.[0]?.strong).toBe(true);
    expect(table?.rows[1]?.[1]?.text).toMatch(/^Every minute on the minute/);
    // La colonne des explications est la plus large.
    expect(table?.grow).toEqual([1, 3.2]);
  });

  it("une fiche du coach allumée compte aussi ; coupée, non", () => {
    const mine = (on: boolean) => ({
      off: [],
      mine: [{ id: "m1", title: "Échauffement", text: "5 min à RPE 4", on }],
    });
    const keys = (on: boolean) =>
      allFiches(book({ weeks: plainWeeks(), fiches: mine(on) })).map((fiche) => fiche.key);
    expect(keys(true)).toEqual(["force-force-a", "mine-m1", "reperes", "abreviations"]);
    expect(keys(false)).not.toContain("abreviations");
  });

  it("A4 : seule sur la dernière feuille, après les Repères", () => {
    const pdf = pdfBook(book({ weeks: sdtWeeks() }), "a4");
    const sheets = pdf.pages.filter(
      (page): page is FichePage | FichesPage => page.kind === "fiche" || page.kind === "fiches",
    );
    expect(
      sheets.map((page) =>
        page.kind === "fiches" ? page.fiches.map((fiche) => fiche.key) : [page.fiche.key],
      ),
    ).toEqual([["force-force"], ["reperes"], ["abreviations"]]);
  });
});
