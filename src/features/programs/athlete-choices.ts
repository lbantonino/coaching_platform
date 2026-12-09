import { paceToSpeedKmh } from "@/domain/training/pace";
import type { createClient } from "@/lib/supabase/server";

// « Pour qui ? » et « Publier pour qui ? » (tranche 5, maquette v18) : les sportifs de l'organisation,
// chacun avec ses repères sous son nom (« VMA 16,5 km/h · FTP 250 W »). Organisation DÉJÀ vérifiée
// par l'appelant (requireOrgAccess) ; la RLS reste la dernière défense.

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type AthleteChoice = {
  id: string;
  name: string;
  firstName: string;
  photoPath: string | null;
  // « VMA 16,5 km/h · FTP 250 W », null sans repère.
  detail: string | null;
};

const decimal = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });

export function athleteChoiceDetail(values: {
  vmaKmh: number | null;
  ftpWatts: number | null;
}): string | null {
  const parts = [
    values.vmaKmh !== null ? `VMA ${decimal.format(values.vmaKmh)} km/h` : null,
    values.ftpWatts !== null ? `FTP ${Math.round(values.ftpWatts)} W` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

// Les sportifs actifs (non archivés), par prénom ; le repère le plus récent fait foi.
export async function listAthleteChoices(
  supabase: Supabase,
  organizationId: string,
): Promise<AthleteChoice[]> {
  const [profiles, metrics] = await Promise.all([
    supabase
      .from("athlete_profiles")
      .select("id, first_name, display_name, photo_path")
      .eq("organization_id", organizationId)
      .neq("status", "archived")
      .order("first_name"),
    supabase
      .from("athlete_reference_metrics")
      .select("athlete_id, kind, pace_min_sec_per_km, watts, measured_on, created_at")
      .eq("organization_id", organizationId)
      .in("kind", ["pace_vma", "power_ftp"])
      .order("measured_on", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  if (profiles.error || metrics.error) throw new Error("Lecture des sportifs impossible.");
  const latest = (athleteId: string, kind: string) =>
    (metrics.data ?? []).find(
      (row) =>
        row.athlete_id === athleteId &&
        row.kind === kind &&
        (kind === "pace_vma" ? row.pace_min_sec_per_km !== null : row.watts !== null),
    );
  return (profiles.data ?? []).map((profile) => {
    const vma = latest(profile.id, "pace_vma")?.pace_min_sec_per_km ?? null;
    const ftp = latest(profile.id, "power_ftp")?.watts ?? null;
    return {
      id: profile.id,
      name: profile.display_name ?? profile.first_name,
      firstName: profile.first_name,
      photoPath: profile.photo_path ?? null,
      detail: athleteChoiceDetail({ vmaKmh: vma ? paceToSpeedKmh(vma) : null, ftpWatts: ftp }),
    };
  });
}
