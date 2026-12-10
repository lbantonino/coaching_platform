"use client";

import { ChevronRight, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { useToast } from "@/components/ui/toast";
import { startProgram } from "@/features/programs/actions";
import type { StartOption } from "@/features/programs/start";

import { ofName, originOf, StartPicker } from "./start-picker";

// Départ (tranche 5, maquette v18, startHtml) : un seul écran, tout facultatif. « Partir de » : deux
// cases depuis le 10/12 (point 9), « Page blanche » et « Un modèle de programme » ; la seconde ouvre
// la fenêtre des modèles (les miens, ceux de Coory, les anciens programmes du sportif), puis montre
// le choix et rouvre la fenêtre pour en changer. Ensuite l'organisation de la semaine,
// le nombre de séances par semaine et de semaines ; « Commencer » crée le brouillon (ou le modèle de
// programme) et ouvre l'éditeur. Le sportif se choisit à la fin, au moment de publier.

type Scheduling = "ordered" | "fixed";

const BLANK = "blank";

const sectionLabel = "text-[13px] leading-[1.3] font-bold text-text-2";

// Une carte de choix (maquette .model) : choisie = anneau violet de 2 px.
const choiceClass =
  "flex min-h-[92px] min-w-0 flex-col items-start gap-1 rounded-[15px] bg-surface px-4 py-3.5 text-left inset-ring inset-ring-line-2 transition-[scale,box-shadow] duration-150 active:scale-[0.98] aria-pressed:inset-ring-2 aria-pressed:inset-ring-accent-line aria-pressed:shadow-lift";

export function StartForm({
  organizationId,
  asTemplate,
  athlete,
  options,
  initial,
}: {
  organizationId: string;
  asTemplate: boolean;
  athlete: { id: string; firstName: string } | null;
  options: StartOption[];
  initial: { choice: string; scheduling: Scheduling; sessionsPerWeek: number; weeksCount: number };
}) {
  const router = useRouter();
  const toast = useToast();
  const [choice, setChoice] = useState(initial.choice);
  const [scheduling, setScheduling] = useState<Scheduling>(initial.scheduling);
  const [perWeek, setPerWeek] = useState(initial.sessionsPerWeek);
  const [weeks, setWeeks] = useState(initial.weeksCount);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [picking, setPicking] = useState(false);
  const picked = options.find((item) => item.id === choice) ?? null;

  // Choisir un modèle (ou un ancien programme) reprend son rythme et son organisation (maquette).
  const choose = (id: string) => {
    setPicking(false);
    setChoice(id);
    const option = options.find((item) => item.id === id);
    if (!option) return;
    setWeeks(option.weeksCount);
    setPerWeek(option.sessionsPerWeek);
    setScheduling(option.scheduling);
  };

  // 1 à 7, plus le rythme de la source s'il dépasse 7 (plusieurs séances par jour) : le garder ne
  // retire aucune séance.
  const sourceRhythm = options.find((item) => item.id === choice)?.sessionsPerWeek ?? 0;
  const perWeekChoices = [1, 2, 3, 4, 5, 6, 7, ...(sourceRhythm > 7 ? [sourceRhythm] : [])];

  const begin = () =>
    startTransition(async () => {
      setError(null);
      const option = options.find((item) => item.id === choice);
      const result = await startProgram(organizationId, {
        athleteId: athlete?.id ?? null,
        start: option
          ? option.kind === "copy"
            ? { kind: "copy", programId: option.id }
            : { kind: "template", templateId: option.id }
          : { kind: "blank" },
        scheduling,
        sessionsPerWeek: perWeek,
        weeksCount: weeks,
        asTemplate,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // Textes de la maquette (startgo), sauf le modèle : il s'enregistre tout seul.
      toast(
        asTemplate
          ? option
            ? "Modèle de programme commencé : change ce que tu veux, il s'enregistre tout seul."
            : "Modèle de programme commencé : écris la première séance."
          : option
            ? "Programme créé à partir du modèle : tout reste modifiable."
            : "Programme créé : écris la première séance.",
      );
      router.push(result.href);
    });

  const lead = `${asTemplate ? "Un programme type, sans sportif ni date. " : athlete ? `Pour ${athlete.firstName}. ` : ""}Tout est facultatif : tu pourras tout changer en écrivant.`;
  const foot = asTemplate
    ? // Le modèle est créé tout de suite et s'enregistre à chaque changement (pas de bouton
      // « Enregistrer le modèle » comme dans la maquette).
      "Il se range tout de suite dans « Modèles de programme » et s'enregistre à chaque changement : il servira de départ à tes prochains programmes."
    : athlete
      ? `${athlete.firstName} reçoit le programme quand tu le publies. Tu pourras encore changer de sportif d'ici là.`
      : "Le sportif se choisit à la fin, au moment de publier. Ou jamais : enregistre le programme comme modèle.";

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-col gap-5 pt-1.5 lg:gap-[22px] lg:pt-3">
      <div>
        <h2 className="text-[24px] leading-[1.2] font-bold tracking-[-0.02em] text-text">
          {asTemplate ? "Nouveau modèle de programme" : "Nouveau programme"}
        </h2>
        <p className="mt-1 text-[14.5px] leading-[1.5] text-muted">{lead}</p>
      </div>

      <section className="flex flex-col gap-2.5" aria-labelledby="depart-source">
        <h3 id="depart-source" className={sectionLabel}>
          Partir de
        </h3>
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
          <button
            type="button"
            aria-pressed={choice === BLANK}
            onClick={() => setChoice(BLANK)}
            className={choiceClass}
          >
            <strong className="text-[14.5px] leading-[1.35] font-bold text-text">
              Page blanche
            </strong>
            <span className="text-[12.5px] leading-[1.4] text-muted">
              Tu écris toutes les séances toi-même
            </span>
          </button>
          <button
            type="button"
            aria-pressed={picked !== null}
            aria-haspopup="dialog"
            onClick={() => setPicking(true)}
            className={`${choiceClass} relative pr-11 lg:col-span-2`}
          >
            <strong className="text-[14.5px] leading-[1.35] font-bold text-text">
              Un modèle de programme
            </strong>
            {picked ? (
              <>
                <span className="text-[12px] leading-[1.3] font-semibold text-accent-text">
                  {originOf(picked, athlete?.firstName ?? null)}
                </span>
                <span className="text-[14.5px] leading-[1.35] font-semibold [overflow-wrap:anywhere] text-text">
                  {picked.title}
                </span>
                <span className="text-[12.5px] leading-[1.4] text-muted">{picked.detail}</span>
              </>
            ) : (
              <span className="text-[12.5px] leading-[1.4] text-muted">
                {athlete
                  ? `Un de tes modèles, un modèle Coory ou un ancien programme ${ofName(athlete.firstName)}`
                  : "Un de tes modèles ou un modèle Coory"}
              </span>
            )}
            <ChevronRight
              aria-hidden
              size={18}
              strokeWidth={2}
              className="absolute top-1/2 right-4 -translate-y-1/2 text-faint"
            />
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-2.5" aria-labelledby="depart-organisation">
        <h3 id="depart-organisation" className={sectionLabel}>
          Organisation de la semaine
        </h3>
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          <button
            type="button"
            aria-pressed={scheduling === "ordered"}
            onClick={() => setScheduling("ordered")}
            className={choiceClass}
          >
            <strong className="text-[14.5px] leading-[1.35] font-bold text-text">
              Séances dans l&apos;ordre
            </strong>
            <span className="text-[12.5px] leading-[1.4] text-muted">
              Le sportif fait ses {perWeek} séance{perWeek > 1 ? "s" : ""} quand il peut dans la
              semaine. Idéal avec des horaires qui changent.
            </span>
          </button>
          <button
            type="button"
            aria-pressed={scheduling === "fixed"}
            onClick={() => setScheduling("fixed")}
            className={choiceClass}
          >
            <strong className="text-[14.5px] leading-[1.35] font-bold text-text">
              Jours fixes
            </strong>
            <span className="text-[12.5px] leading-[1.4] text-muted">
              Chaque séance a son jour, du lundi au dimanche. Un jour vide est du repos et
              n&apos;apparaît pas dans le PDF.
            </span>
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-2.5" aria-labelledby="depart-rythme">
        <h3 id="depart-rythme" className={sectionLabel}>
          Séances par semaine
        </h3>
        <div role="group" aria-labelledby="depart-rythme" className="flex flex-wrap gap-1.5">
          {perWeekChoices.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={perWeek === n}
              onClick={() => setPerWeek(n)}
              className="grid size-11 place-items-center rounded-[11px] bg-field text-[15px] font-bold text-text tabular-nums inset-ring inset-ring-field-ring transition-[scale,background-color] duration-150 active:scale-[0.96] aria-pressed:bg-cta aria-pressed:text-on-cta aria-pressed:inset-ring-0"
            >
              {n}
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2.5" aria-labelledby="depart-semaines">
        <h3 id="depart-semaines" className={sectionLabel}>
          Nombre de semaines
        </h3>
        <div className="inline-flex w-max items-center gap-1 rounded-[12px] bg-surface-2 p-1 inset-ring inset-ring-line-2">
          <button
            type="button"
            aria-label="Une semaine de moins"
            disabled={weeks <= 1}
            onClick={() => setWeeks((value) => Math.max(1, value - 1))}
            className="grid size-11 place-items-center rounded-[9px] text-text transition-[scale,background-color] duration-150 hover:bg-surface active:scale-[0.94] disabled:text-faint disabled:hover:bg-transparent"
          >
            <Minus aria-hidden className="size-[18px]" strokeWidth={2.2} />
          </button>
          <input
            readOnly
            aria-label="Nombre de semaines"
            value={`${weeks} semaine${weeks > 1 ? "s" : ""}`}
            className="w-[124px] bg-transparent text-center text-[17px] font-bold text-text tabular-nums outline-none"
          />
          <button
            type="button"
            aria-label="Une semaine de plus"
            disabled={weeks >= 52}
            onClick={() => setWeeks((value) => Math.min(52, value + 1))}
            className="grid size-11 place-items-center rounded-[9px] text-text transition-[scale,background-color] duration-150 hover:bg-surface active:scale-[0.94] disabled:text-faint disabled:hover:bg-transparent"
          >
            <Plus aria-hidden className="size-[18px]" strokeWidth={2.2} />
          </button>
        </div>
      </section>

      {error ? (
        <p role="alert" className="text-[13.5px] leading-[1.45] font-semibold text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
        <p className="max-w-[48ch] text-[13px] leading-[1.5] text-muted">{foot}</p>
        <button
          type="button"
          onClick={begin}
          disabled={pending}
          aria-busy={pending}
          className="inline-flex h-12 w-full items-center justify-center rounded-[12px] bg-cta px-6 text-[15px] font-semibold text-on-cta transition-[scale,background-color,opacity] duration-150 hover:bg-cta-hover active:scale-[0.98] disabled:opacity-60 lg:w-auto"
        >
          Commencer
        </button>
      </div>
      <StartPicker
        open={picking}
        onClose={() => setPicking(false)}
        options={options}
        athleteFirstName={athlete?.firstName ?? null}
        chosen={choice}
        onChoose={choose}
      />
    </div>
  );
}
