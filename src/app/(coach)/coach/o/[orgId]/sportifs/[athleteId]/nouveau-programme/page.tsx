import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageBody, PageHeader, PageLoading, pageMainClass } from "@/components/layout/page-header";
import { getAthlete } from "@/features/athletes/queries";
import { requireOrgAccess } from "@/features/auth/guards";
import { loadStartCopies, loadStartTemplates, startInitial } from "@/features/programs/start";

import { StartForm } from "../../../programmes/nouveau/start-form";

export const metadata: Metadata = {
  title: "Nouveau programme",
};

// « Créer un programme » depuis la fiche d'un sportif (demande d'Antonino du 11/11, D-163) : on
// reste chez le sportif. Le Départ (tranche 5) s'ouvre pour lui (« Pour Prénom »), ses anciens
// programmes en tête de « Partir de », et « ← Prénom Nom » ramène à son onglet Programme. Mêmes
// adresses que la page Programmes : ?modele=<id> (partir d'un modèle), ?depart=copie (copier son
// dernier programme).
export default function NewAthleteProgramPage({
  params,
  searchParams,
}: PageProps<"/coach/o/[orgId]/sportifs/[athleteId]/nouveau-programme">) {
  return (
    <main className={pageMainClass}>
      <Suspense fallback={<PageLoading />}>
        {Promise.all([params, searchParams]).then(([{ orgId, athleteId }, query]) => (
          <NewAthleteProgram orgId={orgId} athleteId={athleteId} query={query} />
        ))}
      </Suspense>
    </main>
  );
}

async function NewAthleteProgram({
  orgId,
  athleteId,
  query,
}: {
  orgId: string;
  athleteId: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const { membership } = await requireOrgAccess(orgId);
  const organizationId = membership.organizationId;
  // Sportif inconnu ou d'une autre organisation : même réponse (404), sans révéler son existence.
  const athlete = await getAthlete(organizationId, athleteId);
  if (!athlete) notFound();
  if (athlete.status === "archived") {
    // Fiche archivée (revue MVP du 13/11, B11) : on le dit au lieu de créer un programme.
    const archived = athlete;
    const fiche = `/coach/o/${organizationId}/sportifs/${archived.id}`;
    return (
      <>
        <PageHeader
          title="Nouveau programme"
          back={{ href: `${fiche}?onglet=programme`, label: archived.displayName }}
          visibleTitle={false}
        />
        <PageBody>
          <section className="flex flex-col items-start gap-3 rounded-[20px] bg-surface p-5 lg:p-6">
            <h2 className="text-[19px] leading-[1.25] font-bold tracking-[-0.015em] text-text">
              La fiche de {archived.firstName} est archivée
            </h2>
            <p className="max-w-[520px] text-[14.5px] leading-[1.55] text-muted">
              Réactive-la (onglet Profil, statut) pour lui créer un programme.
            </p>
            <Link
              href={`${fiche}?onglet=profil`}
              className="inline-flex h-11 items-center rounded-[12px] bg-cta px-4 text-[14px] font-semibold text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.98]"
            >
              Ouvrir son profil
            </Link>
          </section>
        </PageBody>
      </>
    );
  }

  const fiche = `/coach/o/${organizationId}/sportifs/${athlete.id}`;
  const [templates, copies] = await Promise.all([
    loadStartTemplates(organizationId),
    loadStartCopies(organizationId, athlete.id),
  ]);
  const options = [...copies, ...templates];
  const initial = startInitial(options, {
    templateId: typeof query.modele === "string" ? query.modele : null,
    copy: query.depart === "copie",
  });

  // Chaque arrivée sur le Départ repart de zéro (D-178), voir programmes/nouveau.
  const visit = crypto.randomUUID();

  return (
    <>
      <PageHeader
        title="Nouveau programme"
        back={{ href: `${fiche}?onglet=programme`, label: athlete.displayName }}
        visibleTitle={false}
      />
      <PageBody>
        <StartForm
          key={visit}
          organizationId={organizationId}
          asTemplate={false}
          athlete={{ id: athlete.id, firstName: athlete.firstName }}
          options={options}
          initial={initial}
        />
      </PageBody>
    </>
  );
}
