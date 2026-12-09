import type { Metadata } from "next";
import { Suspense } from "react";

import { PageBody, PageHeader, PageLoading, pageMainClass } from "@/components/layout/page-header";
import { getAthlete } from "@/features/athletes/queries";
import { requireOrgAccess } from "@/features/auth/guards";
import { loadStartCopies, loadStartTemplates, startInitial } from "@/features/programs/start";

import { StartForm } from "./start-form";

export const metadata: Metadata = {
  title: "Nouveau programme",
};

// Départ (tranche 5, maquette v18) : remplace l'assistant en 4 étapes. Adresses : ?sportif=<id> (le
// programme est pour lui : « Pour Prénom » ; sinon il se choisit au moment de publier), ?modele=<id>
// (« Utiliser ce modèle » : le modèle est choisi, avec son rythme et son organisation), ?type=modele
// (« Nouveau modèle de programme » : sans sportif ni date), ?depart=copie (avec ?sportif : son
// dernier programme publié est choisi). Ancienne adresse ?modele=nouveau = ?type=modele.
export default function NewProgramPage({
  params,
  searchParams,
}: PageProps<"/coach/o/[orgId]/programmes/nouveau">) {
  return (
    <main className={pageMainClass}>
      <Suspense fallback={<PageLoading />}>
        {Promise.all([params, searchParams]).then(([{ orgId }, query]) => (
          <NewProgram orgId={orgId} query={query} />
        ))}
      </Suspense>
    </main>
  );
}

async function NewProgram({
  orgId,
  query,
}: {
  orgId: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const { membership } = await requireOrgAccess(orgId);
  const organizationId = membership.organizationId;
  const base = `/coach/o/${organizationId}/programmes`;
  const asTemplate = query.type === "modele" || query.modele === "nouveau";
  const found =
    !asTemplate && typeof query.sportif === "string"
      ? await getAthlete(organizationId, query.sportif)
      : null;
  // Un sportif archivé ne reçoit pas de nouveau programme : le Départ continue sans lui.
  const athlete = found && found.status !== "archived" ? found : null;
  const [templates, copies] = await Promise.all([
    loadStartTemplates(organizationId),
    athlete ? loadStartCopies(organizationId, athlete.id) : Promise.resolve([]),
  ]);
  const options = [...copies, ...templates];
  const initial = startInitial(options, {
    templateId: typeof query.modele === "string" ? query.modele : null,
    copy: query.depart === "copie",
  });

  // Chaque arrivée sur le Départ repart de zéro (D-178) : Next 16 garde l'état d'une page déjà
  // visitée ; sans cette clé, « Utiliser » un 2e modèle rouvrait le Départ avec le 1er.
  const visit = crypto.randomUUID();

  return (
    <>
      <PageHeader
        title={asTemplate ? "Nouveau modèle de programme" : "Nouveau programme"}
        back={
          asTemplate
            ? { href: `${base}?onglet=modeles-programme`, label: "Modèles de programme" }
            : { href: base, label: "Mes programmes" }
        }
        visibleTitle={false}
      />
      <PageBody>
        <StartForm
          key={visit}
          organizationId={organizationId}
          asTemplate={asTemplate}
          athlete={athlete ? { id: athlete.id, firstName: athlete.firstName } : null}
          options={options}
          initial={initial}
        />
      </PageBody>
    </>
  );
}
