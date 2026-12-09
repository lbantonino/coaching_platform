import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageBody, PageHeader, PageLoading, pageMainClass } from "@/components/layout/page-header";
import { TEMPLATE_SESSION_KEY, templatePlan } from "@/domain/training/blocks/session";
import { chosenDiscipline } from "@/domain/training/discipline";
import { requireOrgAccess } from "@/features/auth/guards";
import { listLearnedWords } from "@/features/programs/learned-words";
import { listLibraryChoices } from "@/features/programs/library-choices";
import {
  getProgramTemplate,
  getSessionTemplate,
  listSessionTemplateChoices,
} from "@/features/programs/templates";
import { todayIsoInBrussels } from "@/lib/format";

import {
  BlocksSessionEditor,
  SessionHeaderActions,
  type BlocksSessionMeta,
} from "../../_blocs/blocks-session-editor";
import { EditorProvider } from "../../_editor/editor-provider";
import { EditorHeaderActions, ProgramEditor, type EditorMeta } from "../../_editor/program-editor";
import { SafeBack } from "../../_session/safe-leave";

import { SessionTemplateView } from "./session-template-view";

export const metadata: Metadata = {
  title: "Modèle",
};

// Un modèle (onglets « Modèles de programme » et « Modèles de séance »). Modèle de programme : l'éditeur
// de programme, sans sportif ni dates (« Semaine 1 à N ») ; un modèle Coory s'y lit sans se modifier.
// Modèle de séance à moi : l'éditeur de séance en blocs (tranche 5), enregistré dans le modèle ; un
// modèle de séance Coory : sa lecture, et « Personnaliser » pour en faire une copie à soi.
export default function TemplatePage({
  params,
  searchParams,
}: PageProps<"/coach/o/[orgId]/programmes/modeles/[templateId]">) {
  return (
    <Suspense
      fallback={
        <main className={pageMainClass}>
          <PageLoading />
        </main>
      }
    >
      {Promise.all([params, searchParams]).then(([{ orgId, templateId }, query]) => (
        <Template
          orgId={orgId}
          templateId={templateId}
          // Retour de l'éditeur d'une séance du modèle : sa semaine et la séance.
          focus={{
            week: Number(typeof query.semaine === "string" ? query.semaine : NaN) || null,
            session: typeof query.seance === "string" ? query.seance : null,
          }}
        />
      ))}
    </Suspense>
  );
}

async function Template({
  orgId,
  templateId,
  focus,
}: {
  orgId: string;
  templateId: string;
  focus: EditorMeta["focus"];
}) {
  const { user, membership } = await requireOrgAccess(orgId);
  const organizationId = membership.organizationId;
  const base = `/coach/o/${organizationId}/programmes`;
  // Tranche 5 : chaque sorte de modèle a son onglet.
  const back = { href: `${base}?onglet=modeles-programme`, label: "Modèles de programme" };

  const program = await getProgramTemplate(organizationId, templateId);
  if (program?.plan) {
    // Un modèle à moi : ses séances s'ouvrent dans l'agenda, avec la bibliothèque (ordinateur). Un
    // modèle Coory se lit seulement : rien à charger pour écrire.
    const mine = program.source === "mine";
    const [sessionTemplates, library, learned] = await Promise.all([
      listSessionTemplateChoices(organizationId, chosenDiscipline(program.plan.discipline)),
      mine ? listLibraryChoices(user.id, organizationId) : [],
      mine ? listLearnedWords(organizationId) : [],
    ]);
    const meta: EditorMeta = {
      base,
      mode: "template",
      athlete: null,
      publication: null,
      athleteHref: null,
      today: todayIsoInBrussels(),
      templateSource: program.source,
      athleteId: null,
      athletes: null,
      focus,
      sessionTemplates,
      sessionEditor: { athlete: null, library, learned },
      returnTo: null,
      publishContext: null,
    };
    return (
      <main className={`${pageMainClass} lg:h-dvh lg:flex-none`}>
        <EditorProvider
          // Nouvelle version du serveur adoptée sur place (EditorProvider, 18/11).
          key={program.id}
          organizationId={organizationId}
          target={{ kind: "template", templateId: program.id }}
          readOnly={program.source === "coory"}
          initialPlan={program.plan}
          initialRevision={program.version}
        >
          <SafeBack>
            <PageHeader
              title={program.title}
              back={back}
              visibleTitle={false}
              phoneBack={false}
              actions={<EditorHeaderActions base={base} />}
            />
          </SafeBack>
          <PageBody fill>
            <ProgramEditor meta={meta} />
          </PageBody>
        </EditorProvider>
      </main>
    );
  }

  const session = program ? null : await getSessionTemplate(organizationId, templateId);
  if (!session?.session) notFound();
  const sessionBack = { href: `${base}?onglet=modeles-seance`, label: "Modèles de séance" };
  if (session.source === "coory") {
    return (
      <main className={pageMainClass}>
        <PageHeader title={session.title} back={sessionBack} visibleTitle={false} />
        <PageBody>
          <SessionTemplateView
            organizationId={organizationId}
            base={base}
            templateId={session.id}
            title={session.title}
            session={session.session}
          />
        </PageBody>
      </main>
    );
  }

  // Un modèle de séance à moi : la séance en blocs, dans un plan d'une semaine (templatePlan). La
  // bibliothèque propose les autres modèles (pas lui-même).
  const plan = templatePlan(session.title, session.session);
  const [library, learned, templates] = await Promise.all([
    listLibraryChoices(user.id, organizationId),
    listLearnedWords(organizationId),
    listSessionTemplateChoices(organizationId, chosenDiscipline(plan.discipline)),
  ]);
  const meta: BlocksSessionMeta = {
    base,
    programId: session.id,
    sessionKey: TEMPLATE_SESSION_KEY,
    weekIndex: 1,
    athlete: null,
    library,
    learned,
    templates: templates.filter((template) => template.id !== session.id),
    returnTo: sessionBack,
    sessionTemplate: { id: session.id },
  };
  return (
    <main className={pageMainClass}>
      <EditorProvider
        // Comme le modèle de programme : la version enregistrée revient du serveur et s'adopte sur place.
        key={session.id}
        organizationId={organizationId}
        target={{ kind: "session-template", templateId: session.id }}
        readOnly={false}
        initialPlan={plan}
        initialRevision={session.version}
      >
        <SafeBack>
          <PageHeader
            title={session.title}
            back={sessionBack}
            visibleTitle={false}
            phoneBack={false}
            actions={<SessionHeaderActions href={sessionBack.href} />}
          />
        </SafeBack>
        <PageBody>
          <BlocksSessionEditor meta={meta} />
        </PageBody>
      </EditorProvider>
    </main>
  );
}
