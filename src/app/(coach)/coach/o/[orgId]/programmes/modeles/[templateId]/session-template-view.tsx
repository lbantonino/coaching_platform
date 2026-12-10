"use client";

import { Copy, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { markReplace } from "@/components/layout/back-link";
import { SessionDetail } from "@/components/programs/session-detail";
import { useToast } from "@/components/ui/toast";
import type { SessionBody } from "@/domain/training/session-v2";
import { duplicateTemplate } from "@/features/programs/actions";

// Un modèle de séance Coory (tranche 5) : il se lit sans s'écrire. « Personnaliser » en fait une
// copie dans Mes modèles, ouverte aussitôt dans l'éditeur de séance ; le modèle Coory ne change pas.
// (Un modèle à moi s'ouvre directement dans l'éditeur.)
export function SessionTemplateView({
  organizationId,
  base,
  templateId,
  title,
  session,
}: {
  organizationId: string;
  base: string;
  templateId: string;
  title: string;
  session: SessionBody;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  const personalize = () =>
    startTransition(async () => {
      const result = await duplicateTemplate(organizationId, "session", templateId);
      if (!result.ok) return toast(result.message);
      toast(`« ${title} » copiée dans tes modèles : modifie-la à ta façon.`);
      // La copie prend la place du modèle Coory (relecture finale du lot 1) : son retour mène à la
      // liste, pas à l'original.
      const href = `${base}/modeles/${result.templateId}`;
      markReplace(href);
      router.replace(href);
    });

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-3">
      <div className="rounded-[20px] bg-surface p-4 lg:p-[18px]">
        <SessionDetail session={session} />
      </div>
      <p className="flex items-start gap-2 px-1 text-[13px] leading-[1.5] text-muted">
        <Lock aria-hidden size={14} strokeWidth={2} className="mt-[3px] shrink-0" />
        <span>
          Modèle fourni par Coory, en lecture seule. Personnalise-le pour en faire une copie à toi,
          que tu écris à ta façon.
        </span>
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={personalize}
          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[13px] bg-cta px-4 text-[14.5px] font-semibold text-on-cta transition-[scale,background-color] duration-150 hover:bg-cta-hover active:scale-[0.98] disabled:opacity-60 lg:h-10 lg:flex-none lg:rounded-[11px] lg:text-[13.5px]"
        >
          <Copy aria-hidden size={15} strokeWidth={2} />
          Personnaliser
        </button>
      </div>
    </div>
  );
}
