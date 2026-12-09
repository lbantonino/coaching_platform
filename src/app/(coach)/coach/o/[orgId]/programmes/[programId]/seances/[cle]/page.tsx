import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageBody, PageHeader, PageLoading, pageMainClass } from "@/components/layout/page-header";
import type { AthleteValues } from "@/domain/training/blocks/hints";
import { findSession } from "@/domain/training/plan-edit";
import { orderedSessions } from "@/domain/training/scheduling";
import { requireOrgAccess } from "@/features/auth/guards";
import { loadAthleteContext, loadDraft } from "@/features/programs/drafts";
import { listLearnedWords } from "@/features/programs/learned-words";
import { listLibraryChoices } from "@/features/programs/library-choices";
import { listSessionTemplateChoices } from "@/features/programs/templates";
import { createClient } from "@/lib/supabase/server";

import {
  BlocksSessionEditor,
  SessionHeaderActions,
  type BlocksSessionMeta,
} from "../../../_blocs/blocks-session-editor";
import { EditorProvider } from "../../../_editor/editor-provider";
import { SafeBack } from "../../../_session/safe-leave";
import { ficheReturn, programHref } from "../../../_session/links";

export const metadata: Metadata = {
  title: "Séance",
};

// Modifier une séance du programme, en blocs pour tous les sports (tranche 2). Adresse : la clé de la
// séance dans le brouillon. « Terminer » revient à l'éditeur du programme, sur sa semaine ; ou,
// venu de la fiche du sportif (?retour=…, demande d'Antonino du 10/11), à cette fiche.
export default function SessionPage({
  params,
  searchParams,
}: PageProps<"/coach/o/[orgId]/programmes/[programId]/seances/[cle]">) {
  return (
    <main className={pageMainClass}>
      <Suspense fallback={<PageLoading />}>
        {Promise.all([params, searchParams]).then(([{ orgId, programId, cle }, query]) => (
          <Session
            orgId={orgId}
            programId={programId}
            sessionKey={cle}
            returnTo={typeof query.retour === "string" ? query.retour : null}
            editorReturn={typeof query.editeur === "string" ? query.editeur : null}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function Session({
  orgId,
  programId,
  sessionKey,
  returnTo,
  editorReturn,
}: {
  orgId: string;
  programId: string;
  sessionKey: string;
  returnTo: string | null;
  // L'éditeur du programme avait été ouvert depuis la fiche (?editeur=, B15) : il y ramènera.
  editorReturn: string | null;
}) {
  const { user, membership } = await requireOrgAccess(orgId);
  const organizationId = membership.organizationId;
  const base = `/coach/o/${organizationId}/programmes`;
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, organizationId, programId);
  if (!loaded?.draft) notFound();
  const found = findSession(loaded.draft, sessionKey);
  if (!found) notFound();
  // Tous les sports d'une séance peuvent s'y côtoyer : les repères du sportif et la Bibliothèque
  // sont toujours chargés. Les max (% du max) viennent du même chargement que la VMA et la FC max.
  const [athlete, library, learned, templates] = await Promise.all([
    loadAthleteContext(supabase, organizationId, loaded.program.athleteId),
    listLibraryChoices(user.id, organizationId),
    listLearnedWords(organizationId),
    listSessionTemplateChoices(organizationId, loaded.draft.discipline),
  ]);
  const values: AthleteValues | null = athlete
    ? {
        firstName: athlete.firstName,
        vmaKmh: athlete.vmaKmh,
        hrMax: athlete.hrMax,
        ftpWatts: athlete.ftpWatts,
        maxes: Object.fromEntries(
          [...athlete.maxByExercise].map(([exerciseId, max]) => [exerciseId, max.kg]),
        ),
        // La catégorie de l'objectif du programme, sinon celle qu'on déduit du sportif.
        hyroxDivision: loaded.draft.goal?.hyroxDivision ?? athlete.defaultHyroxDivision,
        sex: athlete.sex,
      }
    : null;

  const position =
    orderedSessions(found.week).findIndex((session) => session.key === sessionKey) + 1;
  const meta: BlocksSessionMeta = {
    base,
    programId,
    sessionKey,
    weekIndex: found.week.index,
    athlete: values,
    library,
    learned,
    templates,
    // Retour vers la fiche du sportif : seulement une page de fiche de CETTE organisation (jamais une
    // adresse quelconque reçue dans l'URL).
    returnTo: ficheReturn(returnTo, organizationId)
      ? { href: returnTo as string, label: athlete?.displayName ?? "Fiche du sportif" }
      : null,
    editorReturn: ficheReturn(editorReturn, organizationId),
  };
  const back = meta.returnTo?.href ?? programHref(meta);

  return (
    <EditorProvider
      key={`${programId}:${loaded.revision}`}
      organizationId={organizationId}
      target={{ kind: "program", programId }}
      readOnly={loaded.program.status === "archived"}
      initialPlan={loaded.draft}
      initialRevision={loaded.revision}
    >
      {/* Le retour de l'en-tête enregistre d'abord ce qui attend (revue MVP du 13/11, C7). */}
      <SafeBack>
        <PageHeader
          title={`Séance ${position}`}
          back={{ href: back, label: meta.returnTo?.label ?? loaded.draft.title }}
          visibleTitle={false}
          phoneBack={false}
          actions={<SessionHeaderActions href={back} />}
        />
      </SafeBack>
      <PageBody>
        <BlocksSessionEditor meta={meta} />
      </PageBody>
    </EditorProvider>
  );
}
