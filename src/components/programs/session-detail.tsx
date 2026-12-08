import { isBlocksContent, sessionDiscipline } from "@/domain/training/blocks/session";
import type { ReactNode } from "react";

import { blockCards } from "@/domain/training/blocks/cards";
import { blocksOfSession } from "@/domain/training/blocks/from-v2";
import { disciplineLabels, disciplineStyles, type Discipline } from "@/domain/training/discipline";
import { sessionCards, type SessionCard } from "@/domain/training/session-cards";
import type { SessionBody } from "@/domain/training/session-v2";
import { sessionHeadline, sessionStats } from "@/domain/training/session-view";

import { SessionCardsView, type CardActions } from "./session-cards";

// Détail d'une séance (maquette 03 : panneau de droite EDT-01 sur ordinateur, page « Une séance »
// EDT-05 sur téléphone ; page d'un modèle de séance ; récap de l'éditeur de séance) : titre, deux
// chiffres clés, puis la séance en CARTES (D-187, test sur iPhone du 15/11/2026 : une carte par étape,
// une grande carte pour ce qui se répète ; plus de pastilles ni de RIR ; jamais de graphique).

type Place = { position?: number; week?: string };

// Ce qu'affiche le détail, quelle que soit la séance (structurée v2, ou publiée en v1 en texte).
export type SessionDetailModel = {
  discipline: Discipline;
  title: string;
  // « Hyrox · Séance 2 ».
  kicker: string;
  // « Circuit · Semaine 1 ».
  line: string;
  stats: { label: string; value: string }[];
  cards: SessionCard[];
};

// Brouillon modifiable (page du programme, 24/11/2026) : le nom et la durée se changent sur place, et
// chaque carte ouvre son réglage. Les éléments modifiables viennent de l'éditeur (emplacements).
export type SessionDetailEditing = {
  // Remplace le titre (h2) : un titre qui se renomme d'un clic.
  title?: ReactNode;
  // Remplace la valeur de la case « Durée ».
  duration?: ReactNode;
  onOpen?: (path: string[]) => void;
};

export const titleSize = {
  page: "text-[24px] leading-[1.15]",
  panel: "text-[21px] leading-[1.2]",
} as const;

function Heading({
  model,
  variant,
  title,
}: {
  model: SessionDetailModel;
  variant: "panel" | "page";
  title?: ReactNode;
}) {
  return (
    <div className={`flex flex-col ${variant === "page" ? "gap-1.5 px-1" : "gap-1"}`}>
      <span
        className={`text-[11.5px] font-semibold tracking-[0.05em] uppercase ${disciplineStyles[model.discipline].text}`}
      >
        {model.kicker}
      </span>
      {title ?? (
        <h2 className={`font-bold tracking-[-0.02em] text-text ${titleSize[variant]}`}>
          {model.title}
        </h2>
      )}
      <p className={`text-muted ${variant === "page" ? "text-[13.5px]" : "text-[13px]"}`}>
        {model.line}
      </p>
    </div>
  );
}

function StepBlocks({
  model,
  actions,
  editing,
}: {
  model: SessionDetailModel;
  actions?: CardActions | undefined;
  editing?: SessionDetailEditing | undefined;
}) {
  return (
    <>
      {model.stats.length > 0 ? (
        <dl className="grid grid-cols-2 gap-2">
          {model.stats.map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col gap-0.5 rounded-[12px] bg-surface-2 px-3 py-2.5"
            >
              <dt className="text-[12px] text-muted">{stat.label}</dt>
              <dd className="text-[15px] font-semibold text-text">
                {stat.label === "Durée" && editing?.duration ? editing.duration : stat.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <SessionCardsView
        cards={model.cards}
        discipline={model.discipline}
        {...(actions ? { actions } : {})}
        {...(editing?.onOpen ? { onOpen: editing.onOpen } : {})}
      />
    </>
  );
}

// Panneau (ordinateur) : tout dans la carte. Page (téléphone, modèle) : le titre au-dessus, la carte
// des chiffres et des étapes en dessous.
export function SessionDetailView({
  model,
  variant = "panel",
  heading = true,
  actions,
  editing,
}: {
  model: SessionDetailModel;
  variant?: "panel" | "page";
  // Sans titre : dans une feuille dont l'en-tête porte déjà le nom de la séance.
  heading?: boolean;
  // « ⋯ » des cartes : Dupliquer et Supprimer (page du programme, brouillon modifiable).
  actions?: CardActions | undefined;
  editing?: SessionDetailEditing | undefined;
}) {
  if (variant === "page") {
    return (
      <div className="flex flex-col gap-3">
        <Heading model={model} variant="page" title={editing?.title} />
        <section className="flex flex-col gap-3.5 rounded-[20px] bg-surface p-3 lg:p-4">
          <StepBlocks model={model} actions={actions} editing={editing} />
        </section>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3.5">
      {heading ? <Heading model={model} variant="panel" title={editing?.title} /> : null}
      <StepBlocks model={model} actions={actions} editing={editing} />
    </div>
  );
}

// Le modèle d'une séance structurée (brouillon, modèle de séance). En lecture seule (page d'un modèle,
// aperçus), les cartes se lisent en blocs ; l'ancien éditeur (cartes à actions) garde ses cartes v2
// jusqu'à la tranche 2, car leurs chemins pointent dans la séance v2.
export function sessionDetailModel(
  session: SessionBody,
  variant: "panel" | "page",
  { position, week }: Place,
  editable = false,
): SessionDetailModel {
  const discipline = sessionDiscipline(session.content);
  return {
    discipline,
    title: session.title,
    kicker: [
      disciplineLabels[discipline],
      position ? `Séance ${position}` : null,
      variant === "page" ? week : null,
    ]
      .filter(Boolean)
      .join(" · "),
    line:
      variant === "panel"
        ? [session.sessionType, week].filter(Boolean).join(" · ")
        : `${session.sessionType} · ${sessionHeadline(session)}`,
    stats: sessionStats(session),
    cards:
      editable && !isBlocksContent(session.content)
        ? sessionCards(session.content)
        : blockCards(blocksOfSession(session)),
  };
}

export function SessionBlocks({
  session,
  variant,
}: {
  session: SessionBody;
  variant: "panel" | "page";
}) {
  return <StepBlocks model={sessionDetailModel(session, variant, {})} />;
}

export function SessionDetail({
  session,
  variant = "panel",
  actions,
  editing,
  ...place
}: {
  session: SessionBody;
  variant?: "panel" | "page";
  actions?: CardActions | undefined;
  editing?: SessionDetailEditing | undefined;
} & Place) {
  return (
    <SessionDetailView
      model={sessionDetailModel(session, variant, place, Boolean(actions || editing))}
      variant={variant}
      actions={actions}
      editing={editing}
    />
  );
}
