import { asBlocksContent } from "./blocks/from-v2";
import type { Sport } from "./blocks/schema";
import type { ProgramDiscipline } from "./discipline";
import type { ProgramPlan } from "./program-plan";

// La discipline d'un programme parti d'une page blanche (tranche 5) : « other » à la naissance, elle
// se fixe d'après les séances écrites (au moins un bloc), tant qu'elle vaut « other ». Une discipline
// choisie (modèle, ancien assistant, programme existant) ne change jamais.
// - aucune séance écrite d'un sport natif → « other » ;
// - un seul sport natif, rien d'autre → ce sport ;
// - course et Hyrox seulement → Hyrox (un programme Hyrox court aussi) ;
// - sinon (plusieurs sports natifs, ou un sport natif avec d'autres) → hybride.
const NATIVE: ReadonlySet<Sport> = new Set(["running", "strength", "hyrox"]);

export function settleDiscipline(
  plan: Pick<ProgramPlan, "discipline" | "weeks">,
): ProgramDiscipline {
  if (plan.discipline !== "other") return plan.discipline;
  const natives = new Set<Sport>();
  let others = false;
  for (const week of plan.weeks) {
    for (const session of week.sessions) {
      const content = asBlocksContent(session.content);
      if (content.items.length === 0) continue;
      if (NATIVE.has(content.sport)) natives.add(content.sport);
      else others = true;
    }
  }
  if (natives.size === 0) return "other";
  if (!others && natives.size === 1) return [...natives][0] as ProgramDiscipline;
  if (!others && !natives.has("strength")) return "hyrox";
  return "hybrid";
}
