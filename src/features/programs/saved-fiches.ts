import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { SavedFiche } from "./saved-fiches-schema";

// « Mes fiches enregistrées » de l'organisation (tranche 6), lues sous la RLS : celles d'une autre
// organisation ne remontent jamais. Les plus récentes d'abord, 50 au plus.
export async function listSavedFiches(organizationId: string): Promise<SavedFiche[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_fiches")
    .select("id, title, body")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error("Lecture des fiches enregistrées impossible.");
  return (data ?? []).map((row) => ({ id: row.id, title: row.title, text: row.body }));
}
