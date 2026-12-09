import type { NextRequest } from "next/server";

import { requireOrgAccess } from "@/features/auth/guards";
import { renderBook } from "@/features/programs/pdf/book-pdf";
import { loadPublishedBook } from "@/features/programs/pdf/book-source";
import { pdfResponse } from "@/features/programs/pdf/pdf-response";

// Le PDF du programme (tranche 6, maquette v18) : un livre généré à la demande depuis la version
// PUBLIÉE, au format téléphone (par défaut) ou A4 à imprimer (`?format=a4`), avec la session du coach
// (organisation vérifiée ici, puis la RLS en dernière défense). Programme inconnu, d'une autre
// organisation ou jamais publié : 404, sans rien révéler.
export async function GET(
  request: NextRequest,
  context: RouteContext<"/coach/o/[orgId]/programmes/[programId]/pdf">,
) {
  const { orgId, programId } = await context.params;
  const { user, membership } = await requireOrgAccess(orgId);
  const found = await loadPublishedBook(membership.organizationId, programId, user);
  if (!found) return new Response(null, { status: 404 });
  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "a4" ? "a4" : "phone";
  const { book, pdf } = await renderBook(found.input, format, found.author);
  return pdfResponse(pdf, book.fileName, params.has("telecharger"));
}
