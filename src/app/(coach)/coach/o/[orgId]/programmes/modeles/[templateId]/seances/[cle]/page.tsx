import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageBody, PageHeader, PageLoading, pageMainClass } from "@/components/layout/page-header";
import { chosenDiscipline } from "@/domain/training/discipline";
import { findSession } from "@/domain/training/plan-edit";
import { orderedSessions } from "@/domain/training/scheduling";
import { requireOrgAccess } from "@/features/auth/guards";
import { listLearnedWords } from "@/features/programs/learned-words";
import { listLibraryChoices } from "@/features/programs/library-choices";
import { getProgramTemplate, listSessionTemplateChoices } from "@/features/programs/templates";

import {
  BlocksSessionEditor,
  SessionHeaderActions,
  type BlocksSessionMeta,
} from "../../../../_blocs/blocks-session-editor";
import { EditorProvider } from "../../../../_editor/editor-provider";
import { SafeBack } from "../../../../_session/safe-leave";
import { programHref } from "../../../../_session/links";

export const metadata: Metadata = {
  title: "Séance du modèle",
};

// Modifier une séance d'un modèle de programme « Mes modèles » (phase 4, EDT-F09 : avant, le détail
// des séances d'un modèle ne se modifiait que depuis un programme). Même éditeur de séance que pour un
// programme, enregistré dans le modèle (sa version augmente) ; sans sportif, donc sans repères : les
// valeurs relatives (zone, % VMA, % du max, % FTP) seront converties pour le sportif à la
// publication. Un modèle Coory ne se modifie pas : il faut d'abord le dupliquer dans Mes modèles.
export default function TemplateSessionPage({
  params,
}: PageProps<"/coach/o/[orgId]/programmes/modeles/[templateId]/seances/[cle]">) {
  return (
    <main className={pageMainClass}>
      <Suspense fallback={<PageLoading />}>
        {params.then(({ orgId, templateId, cle }) => (
          <TemplateSession orgId={orgId} templateId={templateId} sessionKey={cle} />
        ))}
      </Suspense>
    </main>
  );
}

async function TemplateSession({
  orgId,
  templateId,
  sessionKey,
}: {
  orgId: string;
  templateId: string;
  sessionKey: string;
}) {
  const { user, membership } = await requireOrgAccess(orgId);
  const organizationId = membership.organizationId;
  const template = await getProgramTemplate(organizationId, templateId);
  if (!template?.plan || template.source !== "mine") notFound();
  const found = findSession(template.plan, sessionKey);
  if (!found) notFound();
  const [library, learned, templates] = await Promise.all([
    listLibraryChoices(user.id, organizationId),
    listLearnedWords(organizationId),
    listSessionTemplateChoices(organizationId, chosenDiscipline(template.plan.discipline)),
  ]);

  const position =
    orderedSessions(found.week).findIndex((session) => session.key === sessionKey) + 1;
  const meta: BlocksSessionMeta = {
    // Les adresses de l'éditeur de séance (retour, duplication) se construisent sur …/modeles/<id>.
    base: `/coach/o/${organizationId}/programmes/modeles`,
    programId: template.id,
    sessionKey,
    weekIndex: found.week.index,
    athlete: null,
    library,
    learned,
    templates,
    returnTo: null,
  };
  const back = programHref(meta);

  return (
    <EditorProvider
      key={`${template.id}:${template.version}`}
      organizationId={organizationId}
      target={{ kind: "template", templateId: template.id }}
      readOnly={false}
      initialPlan={template.plan}
      initialRevision={template.version}
    >
      <SafeBack>
        <PageHeader
          title={`Séance ${position}`}
          back={{ href: back, label: template.title }}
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
