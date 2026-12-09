import type { NextRequest } from "next/server";

import { requireOrgAccess } from "@/features/auth/guards";
import { renderBook } from "@/features/programs/pdf/book-pdf";
import { templateBookInput } from "@/features/programs/pdf/book-source";
import { pdfResponse } from "@/features/programs/pdf/pdf-response";

// L'APERÇU du PDF d'un modèle de programme (tranche 6) : « Semaine 1 à N », sans sportif ni dates, au
// format téléphone (par défaut) ou A4 (`?format=a4`). Un modèle Coory se lit ; un modèle d'une autre
// organisation, inconnu ou archivé : 404, sans rien révéler.
export async function GET(
  request: NextRequest,
  context: RouteContext<"/coach/o/[orgId]/programmes/modeles/[templateId]/apercu-pdf">,
) {
  const { orgId, templateId } = await context.params;
  const { user, membership } = await requireOrgAccess(orgId);
  const found = await templateBookInput(membership.organizationId, templateId, user);
  if (!found) return new Response(null, { status: 404 });
  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "a4" ? "a4" : "phone";
  const { book, pdf } = await renderBook(found.input, format, found.author);
  return pdfResponse(pdf, book.fileName, params.has("telecharger"));
}
