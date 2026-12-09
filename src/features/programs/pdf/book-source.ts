import "server-only";

import type { BookInput } from "@/domain/training/pdf/book";
import {
  bookInputFromPublication,
  emptyAimContext,
  previewDraft,
} from "@/domain/training/pdf/book-input";
import { EMPTY_FICHES } from "@/domain/training/pdf/fiche-settings";
import { buildPublication } from "@/domain/training/program-publication";
import type { CurrentUser } from "@/features/auth/session";
import { getCoachProfile } from "@/features/coach/profile";
import { createClient } from "@/lib/supabase/server";

import { aimContext, loadAthleteContext, loadDraft, loadReperes } from "../drafts";
import { getPublishedProgram } from "../queries";
import { getProgramTemplate } from "../templates";
import { bookInputFromPublished } from "./book-input";

type BookSource = { input: BookInput; author: string };

// L'entrée du livre et son auteur (le coach qui a créé le programme, sinon le coach connecté) ; null :
// programme inconnu, d'une autre organisation ou jamais publié (même réponse, rien n'est révélé).
export async function loadPublishedBook(
  organizationId: string,
  programId: string,
  user: CurrentUser,
): Promise<BookSource | null> {
  const found = await getPublishedProgram(organizationId, programId);
  if (!found) return null;
  const coach = await getCoachProfile(
    found.program.createdBy ? { id: found.program.createdBy, email: null } : user,
  );
  return { input: bookInputFromPublished(found), author: coach.displayName };
}

// L'aperçu du BROUILLON : la publication calculée en mémoire, sans rien écrire. Avec un sportif, les
// valeurs sont figées comme à la publication (allures, FC, charges) et ses repères remplissent la
// fiche « Repères » ; sans sportif, les règles restent écrites (« 90 % VMA »). null : programme
// inconnu, d'une autre organisation, ou brouillon illisible.
export async function draftBookInput(
  organizationId: string,
  programId: string,
  user: CurrentUser,
): Promise<BookSource | null> {
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, organizationId, programId);
  if (!loaded?.draft) return null;
  const { draft, program } = loaded;
  const athlete = program.athleteId
    ? await loadAthleteContext(supabase, organizationId, program.athleteId)
    : null;
  const context = athlete ? aimContext(athlete, draft) : emptyAimContext(draft);
  const reperes = athlete ? await loadReperes(supabase, context) : null;
  const publication = buildPublication(draft, context, reperes ?? undefined);
  const coach = await getCoachProfile(user);
  return {
    input: bookInputFromPublication(
      {
        athleteName: athlete?.displayName ?? null,
        version: null,
        startDate: draft.startDate,
        hyroxDivision: draft.goal?.hyroxDivision ?? null,
      },
      publication,
      reperes,
      draft.fiches ?? EMPTY_FICHES,
    ),
    author: coach.displayName,
  };
}

// L'aperçu d'un MODÈLE de programme (Coory ou de l'organisation) : ni sportif ni dates. null : modèle
// inconnu, archivé, d'une autre organisation, ou illisible.
export async function templateBookInput(
  organizationId: string,
  templateId: string,
  user: CurrentUser,
): Promise<BookSource | null> {
  const template = await getProgramTemplate(organizationId, templateId);
  if (!template?.plan) return null;
  const draft = previewDraft(template.plan);
  const coach = await getCoachProfile(user);
  return {
    input: bookInputFromPublication(
      { athleteName: null, version: null, startDate: null, hyroxDivision: null },
      buildPublication(draft, emptyAimContext(draft)),
      null,
      template.plan.fiches ?? EMPTY_FICHES,
    ),
    author: coach.displayName,
  };
}
