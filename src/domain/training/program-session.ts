import { z } from "zod";

import { DISCIPLINES } from "./discipline";
import type { SessionDraft } from "./session-v2";

// Contenu d'une séance de programme (D-46) : un objet STRUCTURÉ, pas un grand champ de texte libre
// (CLAUDE.md). Il est figé dans la publication (publication_sessions.session_json) et relu ici à
// chaque affichage : une donnée mal formée est écartée plutôt qu'affichée de travers.
// Tranche 1 : la forme qu'il faut pour AFFICHER une séance (étapes, répétitions, conseils). L'éditeur
// propre à chaque discipline (tranche 2) l'enrichira (allures et charges calculées, stations Hyrox…)
// en augmentant schema_version.

const text = (max: number) => z.string().trim().min(1).max(max);

// Une étape : « Échauffement · 20 min », avec ses lignes, et éventuellement un bloc répété
// (« Répéter 4 fois : 5 min @4:55 min/km, 2 min de récupération »).
const stepSchema = z.object({
  title: text(80),
  // Pastille à droite du titre : « 20 min », « 4 × 5 min ».
  badge: text(30).optional(),
  // Version courte pour le résumé des cartes : « 20 min échauffement ».
  short: text(80).optional(),
  lines: z.array(text(200)).max(20).default([]),
  repeat: z
    .object({ times: z.number().int().min(2).max(50), lines: z.array(text(200)).min(1).max(10) })
    .optional(),
});

export const programSessionSchema = z.object({
  title: text(80),
  discipline: z.enum(DISCIPLINES).nullable(),
  // Nature de la séance : « Intervalles », « Circuit », « Endurance », « Force »…
  sessionType: text(40),
  durationMinutes: z.number().int().min(5).max(600),
  objective: text(200).optional(),
  coachTips: text(1000).optional(),
  steps: z.array(stepSchema).min(1).max(30),
  // Séance faite AVEC le coach (demande d'Antonino du 26/10) : elle correspond à une séance encadrée
  // de son agenda (ex. coaching du mardi 7 h, circuit collectif du samedi) et compte dans les séances
  // de la semaine du sportif, au lieu de s'y ajouter.
  withCoach: z.object({ sessionId: z.uuid() }).optional(),
});

export type ProgramSessionContent = z.infer<typeof programSessionSchema>;
export type ProgramSessionStep = z.infer<typeof stepSchema>;

// Contenu d'une séance v1 (publiée avant l'éditeur) ; null s'il est mal formé (écarté plutôt
// qu'affiché de travers). Les séances v2 et v3 ont leurs propres schémas de lecture (session-v2.ts) ;
// depuis la tranche 7, plus aucune n'est traduite dans cette forme v1 (program-upgrade.ts ne passe
// ici que les séances sans numéro de schéma).
export function parseProgramSession(value: unknown): ProgramSessionContent | null {
  const parsed = programSessionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// Une séance v1 reprise SANS PERTE au schéma v2 : chaque étape devient un bloc texte (titre, pastille,
// lignes, répétition). Sert à créer le brouillon d'un programme publié avant l'éditeur. Une séance
// sans discipline (cas théorique) devient « hybrid », la seule forme qui n'accepte que du texte.
export function upgradeV1Session(
  session: ProgramSessionContent,
  key: string,
  withCoach?: { coachSessionId: string; date: string; time?: string },
): SessionDraft {
  // Musculation (recette du 19/11/2026) : l'« Échauffement » en tête et le « Retour au calme » en fin
  // vont dans les champs de la séance ; en blocs texte, l'éditeur les montrait deux fois (le champ
  // vide, puis le bloc). Seulement sans perte : bloc sans répétition, texte dans la limite du champ.
  let steps = session.steps;
  let warmup: string | undefined;
  let cooldown: string | undefined;
  if (session.discipline === "strength") {
    const first = steps[0];
    const firstText = first && steps.length > 1 ? sessionField(first, "échauffement") : null;
    if (firstText) {
      warmup = firstText;
      steps = steps.slice(1);
    }
    const last = steps.at(-1);
    const lastText = last && steps.length > 1 ? sessionField(last, "retour au calme") : null;
    if (lastText) {
      cooldown = lastText;
      steps = steps.slice(0, -1);
    }
  }
  const items = steps.map((step, i) => ({
    id: `t${i + 1}`,
    kind: "text" as const,
    title: step.title,
    ...(step.badge ? { badge: step.badge } : {}),
    lines: step.lines,
    ...(step.repeat ? { repeat: step.repeat } : {}),
  }));
  return {
    key,
    title: session.title,
    sessionType: session.sessionType,
    durationMinutes: session.durationMinutes,
    ...(session.objective ? { objective: session.objective } : {}),
    ...(session.coachTips ? { coachTip: session.coachTips } : {}),
    content:
      session.discipline === "strength"
        ? {
            discipline: "strength",
            ...(warmup ? { warmup } : {}),
            ...(cooldown ? { cooldown } : {}),
            items,
          }
        : { discipline: session.discipline ?? "hybrid", items },
    athleteCanMove: false,
    ...(withCoach ? { withCoach } : {}),
  };
}

// Le texte d'un champ « Échauffement » / « Retour au calme » tiré d'une étape v1 du même nom
// (« 10 min · Cardio léger et mobilité ») ; null si l'étape doit rester un bloc.
function sessionField(step: ProgramSessionStep, name: string): string | null {
  if (step.repeat || step.title.trim().toLocaleLowerCase("fr") !== name) return null;
  const text = [step.badge, ...step.lines].filter(Boolean).join(" · ").trim();
  return text.length > 0 && text.length <= 300 ? text : null;
}
