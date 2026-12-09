import type { BookInput } from "@/domain/training/pdf/book";

import type { PublishedProgram } from "../queries";

// Le livre PDF d'une VERSION PUBLIÉE (tranche 6) : les séances figées, leur jour et leur heure tels que
// l'agenda les montre (un rendez-vous du coach déplacé compris), les fiches et les repères figés dans la
// publication. Le brouillon n'entre jamais dans ce PDF.
export function bookInputFromPublished({ program, athleteName, pdf }: PublishedProgram): BookInput {
  return {
    title: program.title,
    athleteName,
    version: program.publicationNumber,
    startDate: program.startDate,
    sessionsPerWeek: program.sessionsPerWeek,
    weeks: program.weeks.map((week) => ({
      index: week.index,
      name: week.label,
      light: week.light,
      fixed: week.fixed,
      sessions: week.sessions.map((item) => ({
        key: item.key,
        title: item.session.title,
        content: item.session.content,
        durationMinutes: item.session.durationMinutes,
        day: item.day,
        moment: item.moment,
        time: item.time,
        date: item.coachDate,
      })),
    })),
    fiches: pdf.fiches,
    reperes: pdf.reperes,
    hyroxDivision: pdf.hyroxDivision,
  };
}
