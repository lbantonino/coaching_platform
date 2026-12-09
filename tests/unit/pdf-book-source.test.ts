import { describe, expect, it } from "vitest";

import type { SessionContentV3, Step } from "@/domain/training/blocks/schema";
import { pdfBook } from "@/domain/training/pdf/book";
import {
  bookInputFromPublication,
  emptyAimContext,
  fichePage,
  previewBookInput,
  previewDraft,
} from "@/domain/training/pdf/book-input";
import { EMPTY_FICHES } from "@/domain/training/pdf/fiche-settings";
import { planFromDraft, type ProgramDraft } from "@/domain/training/program-plan";
import { buildPublication } from "@/domain/training/program-publication";
import type { SessionDraft } from "@/domain/training/session-v2";
import { bookInputFromPublished } from "@/features/programs/pdf/book-input";
import type { AthleteProgram } from "@/features/programs/queries";

import { draft as baseDraft, runningSession } from "./fixtures/program-v2";
import { easyRun } from "./pdf-book-fixtures";

// Le livre d'une version PUBLIÉE (tranche 6) : les séances figées, le jour et l'heure tels que
// l'agenda les montre, les fiches et les repères figés dans la publication.
const run = easyRun("k1");
const program: AthleteProgram = {
  id: "p1",
  title: "Prépa 10 km",
  goal: null,
  startDate: "2026-11-30",
  weeksCount: 2,
  publicationNumber: 3,
  publishedAt: "2026-11-29T10:00:00Z",
  timing: "upcoming",
  discipline: "running",
  sessionsPerWeek: 2,
  race: null,
  createdBy: null,
  weeks: [
    {
      index: 1,
      label: "Reprise",
      light: false,
      fixed: true,
      monday: "2026-11-30",
      sunday: "2026-12-06",
      sessions: [
        {
          id: "s1",
          key: "k1",
          weekIndex: 1,
          slotIndex: 0,
          session: {
            version: 3,
            title: run.title,
            sessionType: "running",
            durationMinutes: 47,
            athleteCanMove: false,
            content: run.content,
          },
          headline: "",
          day: "tue",
          time: "07:30",
          moment: "morning",
          coachDate: "2026-12-01",
          coach: null,
        },
      ],
    },
    {
      index: 2,
      label: null,
      light: true,
      fixed: false,
      monday: "2026-12-07",
      sunday: "2026-12-13",
      sessions: [],
    },
  ],
};

describe("livre d'une version publiée", () => {
  it("reprend les séances figées, leurs jours, les fiches et les repères", () => {
    const reperes = { vmaKmh: 16, ftpWatts: null, hrMax: null, maxes: [] };
    const fiches = { off: ["fiche-reperes"], mine: [] };
    const input = bookInputFromPublished({
      program,
      athleteName: "Inès Martin",
      pdf: { fiches, reperes, hyroxDivision: "women_open" },
    });
    expect(input).toMatchObject({
      title: "Prépa 10 km",
      athleteName: "Inès Martin",
      version: 3,
      startDate: "2026-11-30",
      sessionsPerWeek: 2,
      fiches,
      reperes,
      hyroxDivision: "women_open",
    });
    expect(input.weeks).toEqual([
      {
        index: 1,
        name: "Reprise",
        light: false,
        fixed: true,
        sessions: [
          {
            key: "k1",
            title: run.title,
            content: run.content,
            durationMinutes: 47,
            day: "tue",
            moment: "morning",
            time: "07:30",
            date: "2026-12-01",
          },
        ],
      },
      { index: 2, name: null, light: true, fixed: false, sessions: [] },
    ]);
  });

  it("une version publiée avant la tranche 6 : toutes les fiches, sans repères figés", () => {
    const input = bookInputFromPublished({
      program,
      athleteName: "Inès Martin",
      pdf: { fiches: EMPTY_FICHES, reperes: null, hyroxDivision: null },
    });
    expect(input.fiches).toEqual(EMPTY_FICHES);
    expect(input.reperes).toBeNull();
  });
});

// L'aperçu (tranche 6, tâche 6) : un brouillon ou un modèle passe par la MÊME construction que la
// publication (buildPublication), calculée en mémoire, puis par la même conversion vers le livre.
const COACH_SESSION = "33333333-3333-4333-8333-333333333333";
const vmaStep: Step = {
  id: "v1",
  t: "step",
  role: "work",
  measure: { type: "time", seconds: 600 },
  target: { type: "vma", from: 90, to: 90 },
};
const vmaContent: SessionContentV3 = { format: "blocks", sport: "running", items: [vmaStep] };

function previewProgram(): ProgramDraft {
  return baseDraft({
    weeks: [
      {
        index: 1,
        name: "Choc",
        light: false,
        scheduling: "fixed",
        sessions: [
          runningSession({ key: "w1-run", fixedDay: "tue", fixedTime: "07:30", moment: "morning" }),
          // Une séance déjà passée à l'éditeur en blocs (contenu v3).
          {
            ...runningSession({ key: "w1-vma", title: "VMA courte", fixedDay: "thu" }),
            content: vmaContent,
          } satisfies SessionDraft,
        ],
      },
      {
        index: 2,
        light: true,
        scheduling: "ordered",
        sessions: [
          runningSession({
            key: "w2-coach",
            withCoach: { coachSessionId: COACH_SESSION, date: "2026-11-05", time: "18:00" },
          }),
          runningSession({ key: "w2-run" }),
        ],
      },
      { index: 3, light: false, scheduling: "ordered", sessions: [] },
    ],
  });
}

// Le premier pas de course (les blocs texte « Objectif » et « Conseil » l'entourent).
const firstTarget = (content: SessionContentV3) =>
  content.items.find((item): item is Step => item.t === "step")?.target;

describe("livre d'un aperçu (brouillon, modèle)", () => {
  it("convertit une publication : jours, dates, moments, heure et séance avec le coach datée", () => {
    const program = previewProgram();
    const publication = buildPublication(program, emptyAimContext(program));
    const input = bookInputFromPublication(
      {
        athleteName: "Inès Martin",
        version: null,
        startDate: program.startDate,
        hyroxDivision: null,
      },
      publication,
      null,
      EMPTY_FICHES,
    );
    expect(input).toMatchObject({
      title: "Prépa HYROX Gand",
      athleteName: "Inès Martin",
      version: null,
      startDate: "2026-10-26",
      sessionsPerWeek: 3,
      reperes: null,
    });
    expect(input.weeks.map((week) => [week.index, week.name, week.light, week.fixed])).toEqual([
      [1, "Choc", false, true],
      [2, "Base", true, false],
      [3, "Spécifique", false, false],
    ]);
    const [run, vma] = input.weeks[0]!.sessions;
    expect(run).toMatchObject({
      key: "w1-run",
      day: "tue",
      moment: "morning",
      time: "07:30",
      date: null,
    });
    expect(vma).toMatchObject({ key: "w1-vma", title: "VMA courte", day: "thu", time: null });
    const [coach, free] = input.weeks[1]!.sessions;
    expect(coach).toMatchObject({ key: "w2-coach", day: "thu", time: "18:00", date: "2026-11-05" });
    expect(free).toMatchObject({ key: "w2-run", day: null, moment: null, time: null, date: null });
    expect(input.weeks[2]!.sessions).toEqual([]);
  });

  it("un brouillon sans sportif garde la règle « 90 % VMA » écrite", () => {
    const program = previewProgram();
    const input = bookInputFromPublication(
      { athleteName: null, version: null, startDate: program.startDate, hyroxDivision: null },
      buildPublication(program, emptyAimContext(program)),
      null,
      EMPTY_FICHES,
    );
    expect(firstTarget(input.weeks[0]!.sessions[1]!.content)).toEqual({
      type: "vma",
      from: 90,
      to: 90,
    });
  });

  it("avec un sportif, la cible en % de VMA est figée en allure", () => {
    const program = previewProgram();
    const context = { ...emptyAimContext(program), vmaKmh: 16 };
    const input = bookInputFromPublication(
      {
        athleteName: "Inès Martin",
        version: null,
        startDate: program.startDate,
        hyroxDivision: null,
      },
      buildPublication(program, context),
      null,
      EMPTY_FICHES,
    );
    expect(firstTarget(input.weeks[0]!.sessions[1]!.content)).toMatchObject({
      type: "pace",
      vmaPercent: { from: 90, to: 90 },
    });
  });

  it("le contexte vide : aucun repère, la catégorie Hyrox de l'objectif", () => {
    const context = emptyAimContext(previewProgram());
    expect(context).toMatchObject({ hrMax: null, vmaKmh: null, ftpWatts: null, sex: null });
    expect(context.maxByExercise.size).toBe(0);
    expect(context.hyroxDivision).toBe("women_open");
  });

  it("un modèle : ni sportif ni dates, les jours fixes restent", () => {
    const plan = planFromDraft(previewProgram());
    const program = previewDraft(plan);
    const input = bookInputFromPublication(
      { athleteName: null, version: null, startDate: null, hyroxDivision: null },
      buildPublication(program, emptyAimContext(program)),
      null,
      plan.fiches ?? EMPTY_FICHES,
    );
    expect(input.startDate).toBeNull();
    expect(input.weeks[0]!.sessions.map((session) => session.day)).toEqual(["tue", "thu"]);
    expect(
      input.weeks.flatMap((week) => week.sessions).every((session) => session.date === null),
    ).toBe(true);
  });
});

// Dans l'éditeur (tâche 7) : le même livre, calculé dans le navigateur pour la feuille « Fiches du PDF »
// (la liste des fiches et la page d'une fiche ajoutée, « Fiche ajoutée au PDF, p. 12. »).
describe("livre de l'éditeur", () => {
  it("un brouillon garde ses dates, un modèle n'en a pas", () => {
    const program = previewProgram();
    expect(previewBookInput(program, emptyAimContext(program), "Inès Martin")).toMatchObject({
      startDate: "2026-10-26",
      athleteName: "Inès Martin",
      version: null,
    });
    const plan = planFromDraft(program);
    expect(previewBookInput(plan, emptyAimContext(previewDraft(plan)), null).startDate).toBeNull();
  });

  it("trouve la page d'une fiche du coach, et rien pour une fiche absente", () => {
    const program = {
      ...previewProgram(),
      fiches: {
        off: [],
        mine: [{ id: "f1", title: "Avant chaque séance", text: "- Boire", on: true }],
      },
    };
    const book = pdfBook(previewBookInput(program, emptyAimContext(program), null), "phone");
    const page = fichePage(book, "mine-f1");
    expect(page).not.toBeNull();
    const found = book.pages.find((candidate) => candidate.number === page);
    expect(found).toMatchObject({ kind: "fiche", fiche: { key: "mine-f1" } });
    expect(fichePage(book, "mine-absente")).toBeNull();
  });
});
