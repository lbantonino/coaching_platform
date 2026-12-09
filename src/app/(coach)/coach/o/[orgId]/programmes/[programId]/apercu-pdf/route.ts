import type { NextRequest } from "next/server";

import { requireOrgAccess } from "@/features/auth/guards";
import { renderBook } from "@/features/programs/pdf/book-pdf";
import { draftBookInput } from "@/features/programs/pdf/book-source";
import { pdfResponse } from "@/features/programs/pdf/pdf-response";

// L'APERÇU du PDF depuis le brouillon (tranche 6) : la publication calculée en mémoire, au format
// téléphone (par défaut) ou A4 (`?format=a4`), fichier « Aperçu - … ». Organisation vérifiée ici, la
// RLS en dernière défense ; programme inconnu ou d'une autre organisation : 404, sans rien révéler.
export async function GET(
  request: NextRequest,
  context: RouteContext<"/coach/o/[orgId]/programmes/[programId]/apercu-pdf">,
) {
  const { orgId, programId } = await context.params;
  const { user, membership } = await requireOrgAccess(orgId);
  const found = await draftBookInput(membership.organizationId, programId, user);
  if (!found) return new Response(null, { status: 404 });
  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "a4" ? "a4" : "phone";
  const { book, pdf } = await renderBook(found.input, format, found.author);
  return pdfResponse(pdf, book.fileName, params.has("telecharger"));
}
