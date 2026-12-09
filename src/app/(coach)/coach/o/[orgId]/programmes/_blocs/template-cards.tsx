"use client";

import { Copy, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { phoneFabClass } from "@/components/layout/mobile-bar";
import { buttonClass } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { SessionBody, SessionDraft } from "@/domain/training/session-v2";
import { createSessionTemplate, duplicateTemplate } from "@/features/programs/actions";

import { SessionTile } from "./session-tile";
import { useDesktop } from "./program-agenda";

// Onglet « Modèles de séance » (tranche 5, maquette v18) : chaque modèle en carte détaillée, comme les
// cases de la semaine (SessionTile : la durée, le sport, TOUTE la séance). Toucher la carte ouvre le
// modèle ; un modèle Coory ne s'écrit pas : « Personnaliser » en fait une copie à soi, ouverte
// aussitôt.

export type SessionTemplateCardData = {
  id: string;
  title: string;
  source: "coory" | "mine";
  // « Musculation », « Vélo », « À écrire ».
  label: string;
  body: SessionBody | null;
};

export function SessionTemplateCard({
  organizationId,
  base,
  template,
}: {
  organizationId: string;
  base: string;
  template: SessionTemplateCardData;
}) {
  const router = useRouter();
  const toast = useToast();
  const desktop = useDesktop();
  const [pending, startTransition] = useTransition();
  const body: SessionBody = template.body ?? {
    title: template.title,
    sessionType: template.label,
    durationMinutes: 5,
    content: { format: "blocks", sport: "running", items: [] },
  };
  // La case d'une séance attend une séance de programme : une clé, sans jour ni rendez-vous.
  const session: SessionDraft = {
    ...body,
    title: template.title,
    key: `modele-${template.id}`,
    athleteCanMove: false,
  };
  const coory = template.source === "coory";
  const personalize = () =>
    startTransition(async () => {
      const result = await duplicateTemplate(organizationId, "session", template.id);
      if (!result.ok) return toast(result.message);
      toast(`« ${template.title} » copiée dans tes modèles : modifie-la à ta façon.`);
      router.push(`${base}/modeles/${result.templateId}`);
    });
  return (
    <article
      data-template-card={template.source}
      aria-label={template.title}
      className="flex min-w-0 flex-col gap-2"
    >
      <SessionTile
        session={session}
        label={coory ? `${template.label} · Coory` : template.label}
        max={desktop ? 12 : 9}
        onOpen={() => router.push(`${base}/modeles/${template.id}`)}
      />
      {coory ? (
        <button
          type="button"
          onClick={personalize}
          disabled={pending}
          className="inline-flex h-11 items-center gap-1.5 self-start rounded-[10px] bg-surface px-3 text-[13px] font-semibold text-text inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 hover:bg-surface-2 active:scale-[0.97] disabled:opacity-60 lg:h-8 lg:rounded-[9px] lg:text-[12.5px]"
        >
          <Copy aria-hidden size={14} strokeWidth={2} />
          Personnaliser
        </button>
      ) : null}
    </article>
  );
}

// « Nouveau modèle de séance » : un modèle vide, ouvert aussitôt pour l'écrire. En-tête sur ordinateur,
// bouton flottant sur téléphone (comme les autres onglets).
export function NewSessionTemplateButton({
  organizationId,
  base,
  variant,
}: {
  organizationId: string;
  base: string;
  variant: "header" | "fab";
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const create = () =>
    startTransition(async () => {
      const result = await createSessionTemplate(organizationId);
      if (!result.ok) return toast(result.message);
      router.push(`${base}/modeles/${result.templateId}`);
    });
  if (variant === "fab") {
    return (
      <button
        type="button"
        onClick={create}
        disabled={pending}
        aria-label="Nouveau modèle de séance"
        data-phone-fab=""
        className={phoneFabClass}
      >
        <Plus aria-hidden size={24} strokeWidth={2.2} />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={create}
      disabled={pending}
      className={buttonClass({
        className:
          "max-lg:hidden lg:h-8! lg:gap-1.5! lg:rounded-[9px]! lg:px-3.5! lg:text-[12.5px]! disabled:opacity-60",
      })}
    >
      <Plus aria-hidden size={13} strokeWidth={2.2} />
      Nouveau modèle de séance
    </button>
  );
}
