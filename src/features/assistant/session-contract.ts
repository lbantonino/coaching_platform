import { z } from "zod";

import { newBlockId } from "@/domain/training/blocks/edit";
import { blocksOfSession } from "@/domain/training/blocks/from-v2";
import { blocksContentSchema, type Block } from "@/domain/training/blocks/schema";
import { isBlocksContent } from "@/domain/training/blocks/session";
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

// Un id par bloc : l'éditeur modifie et supprime par id, et un id recopié par Claude (un groupe lu
// avec voir_brouillon puis ajouté une seconde fois) changerait les deux blocs à la fois. Le premier
// garde le sien (« objective », « tip », « warmup »…), les suivants en reçoivent un nouveau.
function uniqueIds(items: Block[], seen: Set<string>): Block[] {
  return items.map((block) => {
    const id = seen.has(block.id) ? newBlockId() : block.id;
    seen.add(id);
    if (block.t === "group") return { ...block, id, items: uniqueIds(block.items, seen) };
    return id === block.id ? block : { ...block, id };
  });
}

// Une séance écrite par l'assistant, telle qu'elle entre dans le brouillon : en blocs, sans objectif ni
// conseil dans l'enveloppe. Une v2 (carte préparée avant) les convertit en blocs texte ; une séance en
// blocs qui en apporte aussi dans l'enveloppe les reçoit en blocs texte, sauf si elle a déjà les siens
// (l'éditeur ne montre pas l'enveloppe et le PDF l'imprimerait, relecture finale de la tranche 7).
export function asAssistantSession<T extends SessionBody>(body: T): T {
  const { objective, coachTip, ...rest } = body;
  const has = (id: string) =>
    isBlocksContent(body.content) && body.content.items.some((block) => block.id === id);
  const content = blocksOfSession({
    content: body.content,
    ...(objective && !has("objective") ? { objective } : {}),
    ...(coachTip && !has("tip") ? { coachTip } : {}),
  });
  return { ...rest, content: { ...content, items: uniqueIds(content.items, new Set()) } } as T;
}
