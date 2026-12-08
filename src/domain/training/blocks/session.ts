import type { Discipline } from "../discipline";
import type { AnySessionContent, SessionBody, SessionContent } from "../session-v2";
import { blocksOfSession } from "./from-v2";
import { disciplineOfSport, type SessionContentV3 } from "./schema";

// Une séance du brouillon au format en blocs (tranche 2) : la v2 y vit encore, jusqu'à sa première
// modification dans l'éditeur en blocs.

export function isBlocksContent(content: AnySessionContent): content is SessionContentV3 {
  return "format" in content && content.format === "blocks";
}

// Le contenu v2 d'une séance, ou null si elle est déjà en blocs : pour le code v2 qui reste jusqu'à
// son remplacement (anciens éditeurs, assistant IA).
export function v2Content(content: AnySessionContent): SessionContent | null {
  return isBlocksContent(content) ? null : content;
}

// La discipline d'une séance, pour sa couleur, son libellé et la colonne `discipline` des modèles.
export function sessionDiscipline(content: AnySessionContent): Discipline {
  return isBlocksContent(content) ? disciplineOfSport(content.sport) : content.discipline;
}

// La séance au format en blocs, sans rien perdre : l'objectif et le conseil deviennent les blocs texte
// « Objectif » (au début) et « Conseil » (à la fin) et quittent l'enveloppe ; tout le reste est gardé.
// Une séance déjà en blocs est rendue telle quelle (même référence).
export function toBlocksSession<T extends SessionBody>(session: T): T {
  if (isBlocksContent(session.content)) return session;
  const { objective: _objective, coachTip: _coachTip, ...rest } = session;
  return { ...rest, content: blocksOfSession(session) } as T;
}

// Ancienne forme (v2) seulement : pour les écrans pas encore passés aux blocs (tranche 2).
export type V2Session<T extends SessionBody> = T & { content: SessionContent };
export function v2Session<T extends SessionBody>(session: T): V2Session<T> | null {
  return isBlocksContent(session.content) ? null : (session as V2Session<T>);
}
