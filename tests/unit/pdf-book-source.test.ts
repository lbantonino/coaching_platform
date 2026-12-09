import { describe, expect, it } from "vitest";

import { EMPTY_FICHES } from "@/domain/training/pdf/fiche-settings";
import { bookInputFromPublished } from "@/features/programs/pdf/book-input";
import type { AthleteProgram } from "@/features/programs/queries";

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
