import { describe, expect, it } from "vitest";

import { blocksOfSession } from "@/domain/training/blocks/from-v2";
import { agendaPdf, fitWeek, hasFiche, type AgendaWeekPage } from "@/domain/training/pdf-agenda";
import { programKindLabel } from "@/domain/training/discipline";
import { publishedSessionSchema } from "@/domain/training/session-v2";

import { card, demoProgram, hyrox, running, strength } from "./pdf-fixtures";

// PDF 1 « Agenda du programme » (phase 5) : sommaire, une page par semaine, liens ‹ ›.
describe("PDF Agenda du programme", () => {
  it("un sommaire puis une page par semaine, reliés par ‹ › et le bouton central", () => {
    const pdf = agendaPdf(demoProgram(6));
    expect(pdf.pages.map((page) => page.anchor)).toEqual([
      "toc",
      "week-1",
      "week-2",
      "week-3",
      "week-4",
      "week-5",
      "week-6",
    ]);
    const [toc, first, , , , , last] = pdf.pages;
    expect(toc!.nav).toEqual({
      prev: null,
      current: { label: "Sommaire", anchor: "toc" },
      next: { label: "Semaine 1", anchor: "week-1" },
    });
    expect(first!.nav.prev).toEqual({ label: "Sommaire", anchor: "toc" });
    // 28/11 : le bouton du milieu dit ce qu'il fait, « Sommaire » ; la position passe dans le titre.
    expect(first!.nav.current).toEqual({ label: "Sommaire", anchor: "toc" });
    expect((first as AgendaWeekPage).kicker).toBe("Base · 1 sur 6");
    expect(last!.nav.next).toBeNull();
    expect(last!.pageNumber).toBe(7);
    expect(pdf.fileName).toBe("Agenda du programme - Prépa test - Anaïs Test - v1.pdf");
    expect(pdf.footer).toBe("Coory · Coach Test · Version 1");
  });

  it("le sommaire : page de chaque semaine, phase, semaine allégée, course, semaine en cours", () => {
    const toc = agendaPdf(demoProgram(6)).pages[0]!;
    if (toc.kind !== "toc") throw new Error("sommaire attendu");
    expect(toc.subtitle).toBe("9 nov. 2026 → 20 déc. 2026 · 6 semaines · 3 séances par semaine");
    expect(toc.rows[0]).toMatchObject({ page: 2, current: true, phase: 0, tag: "" });
    expect(toc.rows[3]!.tag).toBe("allégée");
    expect(toc.rows[5]).toMatchObject({ tag: "★ course", phase: 1 });
  });

  it("un sommaire trop long continue sur une deuxième page", () => {
    const pdf = agendaPdf(demoProgram(20));
    expect(pdf.pages.filter((page) => page.kind === "toc")).toHaveLength(2);
    expect(pdf.pages[2]!.anchor).toBe("week-1");
    expect(pdf.pages[2]!.pageNumber).toBe(3);
  });

  it("une semaine à jours fixés : 7 jours, Repos, fiches sans exercices, Running en minutes", () => {
    const week = agendaPdf(demoProgram(6)).pages[1] as AgendaWeekPage;
    expect(week.badge).toBe("Jours fixés par le coach");
    expect(week.days.map((day) => day.label)).toEqual([
      "Lundi",
      "Mardi",
      "Mercredi",
      "Jeudi",
      "Vendredi",
      "Samedi",
      "Dimanche",
    ]);
    expect(week.days[0]).toMatchObject({ date: "9 nov.", sessions: [] });
    const [tuesday] = week.days[1]!.sessions;
    expect(tuesday).toMatchObject({
      discipline: "hyrox",
      fiche: { summary: "≈ 43 min · 4 km", anchor: null, page: null },
    });
    // Musculation (décision d'Antonino du 28/11, remplace celle du 16/11) : sa fiche détaille tout ;
    // la carte de la semaine ne garde que son nom et le renvoi à la fiche.
    const wednesday = week.days[2]!.sessions[0]!;
    expect(wednesday).toMatchObject({ title: "Force bas du corps", lines: [] });
    expect(wednesday.fiche).toEqual({ summary: null, anchor: null, page: null });
    const thursday = week.days[3]!.sessions[0]!;
    expect(thursday).toMatchObject({ meta: "≈ 50 min", fiche: null, cut: false });
    // Revue finale C1 : le PDF garde la ligne détaillée, bpm compris (en gris, comme avant la v3).
    expect(thursday.lines[0]).toEqual({
      kind: "line",
      parts: [
        { text: "15 min", tone: "strong" },
        { text: " Z2", tone: "plain" },
        { text: " · 135–150 bpm", tone: "soft" },
      ],
      exercise: true,
    });
  });

  // Revue finale C1 : un Hyrox sans fiche n'est décrit que par sa carte ; la charge y reste.
  it("Hyrox sans fiche : la charge officielle et la limite restent sur la carte du PDF", () => {
    const input = demoProgram(1);
    const short = publishedSessionSchema.parse({
      schemaVersion: 2,
      title: "Circuit court",
      sessionType: "Circuit",
      durationMinutes: 30,
      athleteCanMove: false,
      fixedDay: "fri",
      content: {
        discipline: "hyrox",
        items: [
          {
            id: "b1",
            kind: "block",
            format: "circuit",
            rounds: 5,
            timeCapSec: 1800,
            loads: "official",
            lines: [
              { id: "l1", kind: "run", meters: 600 },
              {
                id: "l2",
                kind: "station",
                station: "sled_push",
                meters: 25,
                loadSource: "official",
                loadKg: 152,
              },
            ],
          },
        ],
      },
    });
    expect(hasFiche(blocksOfSession(short))).toBe(false);
    input.weeks[0]!.sessions.push(card(short));
    const week = agendaPdf(input).pages[1] as AgendaWeekPage;
    const [friday] = week.days[4]!.sessions;
    const text = JSON.stringify(friday!.lines);
    expect(text).toContain("152 kg");
    expect(text).toContain("limite 30 min");
  });

  // Revue finale I1 : le seuil des fiches Hyrox compte les lignes détaillées (réglages compris),
  // comme avant la v3 ; « Hyrox court » garde sa fiche.
  it("Hyrox court : bloc simple avec temps cible et limite, puis 2 tours d'un sled push : il garde sa fiche", () => {
    const court = publishedSessionSchema.parse({
      schemaVersion: 2,
      title: "Hyrox court",
      sessionType: "Circuit",
      durationMinutes: 40,
      athleteCanMove: false,
      content: {
        discipline: "hyrox",
        items: [
          {
            id: "b1",
            kind: "block",
            format: "simple",
            title: "Échauffement",
            targetSec: 600,
            timeCapSec: 900,
            loads: "coach",
            lines: [{ id: "l1", kind: "run", meters: 1000 }],
          },
          {
            id: "b2",
            kind: "block",
            format: "circuit",
            rounds: 2,
            loads: "official",
            lines: [
              {
                id: "l2",
                kind: "station",
                station: "sled_push",
                meters: 50,
                loadSource: "official",
                loadKg: 102,
              },
            ],
          },
        ],
      },
    });
    expect(hasFiche(blocksOfSession(court))).toBe(true);
  });

  it("la course du programme porte une étoile, et un 90 min reste en minutes", () => {
    const input = demoProgram(6);
    const race = { ...running(90), title: "HYROX Test", fixedDay: "sat" as const };
    input.weeks[5]!.sessions.push({ ...card(race), headline: "course", time: "10:40" });
    const week = agendaPdf(input).pages.at(-1) as AgendaWeekPage;
    expect(week.days[5]!.sessions[0]).toMatchObject({
      title: "★ HYROX Test",
      meta: "10:40 · ≈ 90 min",
    });
  });

  it("dans l'ordre : une ligne par séance, sans jour", () => {
    const input = demoProgram(6);
    input.weeks[0]!.fixed = false;
    const week = agendaPdf(input).pages[1] as AgendaWeekPage;
    expect(week.badge).toBe("Dans l'ordre, jours au choix");
    expect(week.days.map((day) => day.label)).toEqual(["Séance 1", "Séance 2", "Séance 3"]);
  });

  it("fiche : toute la musculation, un Hyrox trop long pour une carte, jamais le Running", () => {
    expect(hasFiche(blocksOfSession(strength(40)))).toBe(true);
    expect(hasFiche(blocksOfSession(hyrox(3)))).toBe(true);
    expect(hasFiche(blocksOfSession(running(50)))).toBe(false);
  });

  it("une semaine trop chargée tient sur sa page : séances raccourcies et « détail dans Coory »", () => {
    const day = {
      label: "Lundi",
      date: "9 nov.",
      sessions: Array.from({ length: 3 }, () => ({
        discipline: "running" as const,
        title: "Fractionné",
        meta: "≈ 50 min",
        lines: Array.from({ length: 6 }, (_, i) => ({
          kind: "line" as const,
          parts: [{ text: `${i + 1} min`, tone: "strong" as const }],
          exercise: true,
        })),
        fiche: null,
        cut: false,
      })),
    };
    const sessions = fitWeek(Array.from({ length: 7 }, () => day)).flatMap((d) => d.sessions);
    expect(sessions.some((session) => session.cut)).toBe(true);
    expect(sessions.filter((s) => s.cut).every((s) => s.lines.length <= 3)).toBe(true);
  });
});

// D-180 (demande d'Antonino du 14/11) : la discipline du programme se lit dans le PDF, pour toutes les
// disciplines ; un ancien programme (v1, sans discipline) garde les textes d'avant.
describe("PDF : discipline du programme", () => {
  it("un libellé par discipline", () => {
    expect(programKindLabel("running")).toBe("Programme running");
    expect(programKindLabel("strength")).toBe("Programme musculation");
    expect(programKindLabel("hyrox")).toBe("Programme Hyrox");
    expect(programKindLabel("hybrid")).toBe("Programme hybride");
    expect(programKindLabel(null)).toBeNull();
  });
  it("en-tête et sommaire de l'agenda", () => {
    const pdf = agendaPdf(demoProgram(6));
    expect(pdf.headerSubtitle).toBe("Programme hybride · Agenda · 6 semaines");
    expect(pdf.pages[0]).toMatchObject({ kind: "toc", kicker: "Programme hybride · Sommaire" });
  });
  it("sans discipline (v1) : les textes d'avant", () => {
    const pdf = agendaPdf({ ...demoProgram(6), discipline: null });
    expect(pdf.headerSubtitle).toBe("Agenda du programme · 6 semaines");
    expect(pdf.pages[0]).toMatchObject({ kind: "toc", kicker: "Sommaire" });
  });
});
