import { z } from "zod";

import { blocksContentSchema } from "@/domain/training/blocks/schema";
import { toBlocksSession } from "@/domain/training/blocks/session";
import { sessionBodySchema, type SessionBody } from "@/domain/training/session-v2";

// Le contrat de séance de l'Assistant IA (tranche 7 du programme en blocs) : Claude écrit une séance
// en blocs (v3), sans objectif ni conseil dans l'enveloppe (ce sont des blocs texte, comme dans
// l'éditeur). Le serveur accepte encore la v2 d'une carte préparée avant (sessionBodySchema) et
// convertit TOUT en blocs avant d'écrire : le brouillon ne reçoit plus jamais de v2.
export const assistantSessionSchema = sessionBodySchema
  .omit({ objective: true, coachTip: true })
  .extend({ content: blocksContentSchema });

// Le schéma JSON donné à Claude. Les blocs sont récursifs (répétitions dans des répétitions) : ils
// partent dans $defs, que l'outil doit porter à SA racine, sinon chaque « $ref » reste orphelin et
// l'outil est refusé.
const json = z.toJSONSchema(assistantSessionSchema, { unrepresentable: "any" }) as {
  properties: Record<string, unknown>;
  required?: string[];
  $defs?: Record<string, unknown>;
};
export const assistantSessionJson = {
  properties: json.properties,
  required: json.required ?? [],
  $defs: json.$defs ?? {},
};

// Une séance écrite par l'assistant, telle qu'elle entre dans le brouillon : en blocs.
export function asAssistantSession<T extends SessionBody>(body: T): T {
  return toBlocksSession(body);
}
