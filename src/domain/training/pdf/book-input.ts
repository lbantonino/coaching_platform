import { readStoredSession } from "../blocks/from-v2";
import type { HyroxDivision, ProgramDraft, ProgramPlan } from "../program-plan";
import { buildPublication, type AimContext, type Publication } from "../program-publication";
import { readPublicationSnapshot } from "../publication-snapshot";
import { weekdayOf } from "../scheduling";

import type { BookInput, BookSessionInput, PdfBook } from "./book";
import { EMPTY_FICHES, type FicheSettings, type PublishedReperes } from "./fiche-settings";

// L'APERÇU du livre PDF (tranche 6) : un brouillon ou un modèle passe par la même construction que la
// publication (buildPublication, calculée en mémoire, rien n'est écrit), puis par cette conversion.
// Ce que le coach voit avant de publier est donc ce que la publication produira. Fonctions pures.

export type BookMeta = {
  // null : modèle, ou brouillon sans sportif.
  athleteName: string | null;
  // null pour un aperçu.
  version: number | null;
  // null pour un modèle : « Semaine 1 à N », sans dates.
  startDate: string | null;
  hyroxDivision: HyroxDivision | null;
};

export function bookInputFromPublication(
  meta: BookMeta,
  publication: Publication,
  reperes: PublishedReperes | null,
  fiches: FicheSettings,
): BookInput {
  const snapshot = readPublicationSnapshot(publication.snapshot);
  const byIndex = new Map(snapshot.weeks.map((week) => [week.index, week]));
  const dated = meta.startDate !== null;
  return {
    title: publication.title,
    athleteName: meta.athleteName,
    version: meta.version,
    startDate: meta.startDate,
    sessionsPerWeek: snapshot.sessionsPerWeek,
    weeks: Array.from({ length: publication.weeksCount }, (_, i) => {
      const index = i + 1;
      const week = byIndex.get(index);
      return {
        index,
        name: week?.label ?? null,
        light: week?.light ?? false,
        fixed: week?.scheduling === "fixed",
        sessions: publication.sessions
          .filter((session) => session.weekIndex === index)
          .sort((a, b) => a.slotIndex - b.slotIndex)
          .flatMap((session): BookSessionInput[] => {
            const read = readStoredSession(session.content);
            if (!read) return [];
            return [
              {
                key: session.key,
                title: read.title,
                content: read.content,
                durationMinutes: read.durationMinutes,
                // La date prévue donne le jour (jour fixe, ou rendez-vous du coach) ; un modèle la
                // calcule sur un lundi fictif : seul son jour de la semaine compte.
                day: session.plannedDate ? weekdayOf(session.plannedDate) : null,
                moment: read.moment ?? null,
                time: session.plannedTime ?? null,
                date: dated ? (read.coachDate ?? null) : null,
              },
            ];
          }),
      };
    }),
    fiches,
    reperes,
    hyroxDivision: meta.hyroxDivision,
  };
}

// Sans sportif, rien n'est figé : « 90 % VMA », « 75 % du max » ou « zone 2 » restent des règles
// écrites. La catégorie Hyrox de l'objectif sert encore aux charges officielles.
export function emptyAimContext(draft: Pick<ProgramDraft, "goal">): AimContext {
  return {
    hrMax: null,
    vmaKmh: null,
    ftpWatts: null,
    maxByExercise: new Map(),
    hyroxDivision: draft.goal?.hyroxDivision ?? null,
    sex: null,
  };
}

// Un lundi fictif pour faire passer un modèle par buildPublication : le livre d'un modèle ne montre
// aucune date (startDate null), seuls les jours de la semaine en sont tirés.
const TEMPLATE_MONDAY = "2024-01-01";

export function previewDraft(plan: ProgramPlan): ProgramDraft {
  return { ...plan, startDate: TEMPLATE_MONDAY };
}

// Le livre que l'éditeur calcule dans le navigateur (feuille « Fiches du PDF ») : un brouillon (dates)
// ou un modèle (sans dates), sans les repères figés (lus en base, à la publication et dans l'aperçu).
export function previewBookInput(
  plan: ProgramPlan | ProgramDraft,
  ctx: AimContext,
  athleteName: string | null,
): BookInput {
  const dated = "startDate" in plan;
  const draft = dated ? plan : previewDraft(plan);
  return bookInputFromPublication(
    {
      athleteName,
      version: null,
      startDate: dated ? plan.startDate : null,
      hyroxDivision: draft.goal?.hyroxDivision ?? null,
    },
    buildPublication(draft, ctx),
    null,
    plan.fiches ?? EMPTY_FICHES,
  );
}

// La page où commence une fiche (« Fiche ajoutée au PDF, p. 12. ») ; null si elle n'y est pas.
export function fichePage(book: PdfBook, key: string): number | null {
  const page = book.pages.find(
    (candidate) =>
      (candidate.kind === "fiche" && candidate.fiche.key === key && !candidate.continued) ||
      (candidate.kind === "fiches" && candidate.fiches.some((fiche) => fiche.key === key)),
  );
  return page?.number ?? null;
}
