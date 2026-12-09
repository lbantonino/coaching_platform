import "server-only";

import type { BookInput } from "@/domain/training/pdf/book";
import type { CurrentUser } from "@/features/auth/session";
import { getCoachProfile } from "@/features/coach/profile";

import { getPublishedProgram } from "../queries";
import { bookInputFromPublished } from "./book-input";

// L'entrée du livre et son auteur (le coach qui a créé le programme, sinon le coach connecté) ; null :
// programme inconnu, d'une autre organisation ou jamais publié (même réponse, rien n'est révélé).
export async function loadPublishedBook(
  organizationId: string,
  programId: string,
  user: CurrentUser,
): Promise<{ input: BookInput; author: string } | null> {
  const found = await getPublishedProgram(organizationId, programId);
  if (!found) return null;
  const coach = await getCoachProfile(
    found.program.createdBy ? { id: found.program.createdBy, email: null } : user,
  );
  return { input: bookInputFromPublished(found), author: coach.displayName };
}
