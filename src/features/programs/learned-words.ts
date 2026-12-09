import "server-only";

import type { LearnedWord } from "@/domain/training/blocks/parse";
import { createClient } from "@/lib/supabase/server";

// Les mots appris par l'organisation (« Coory le retient », tranche 3), lus sous la RLS : ceux d'une
// autre organisation ne remontent jamais.
export async function listLearnedWords(organizationId: string): Promise<LearnedWord[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("learned_words")
    .select("key, kind, name")
    .eq("organization_id", organizationId)
    .order("name");
  if (error) throw new Error("Lecture des mots appris impossible.");
  return (data ?? []).flatMap((row) =>
    row.kind === "sport" || row.kind === "exercise"
      ? [{ key: row.key, kind: row.kind, name: row.name }]
      : [],
  );
}
