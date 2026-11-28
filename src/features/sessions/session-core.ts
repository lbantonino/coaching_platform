import "server-only";

import { revalidatePath } from "next/cache";

import { listProgramsLinkedToCoachSession } from "@/features/programs/queries";
import { createClient } from "@/lib/supabase/server";

import type { CoachSession } from "./queries";
import { newlyAddedAthletes, parseSessionForm, type SessionFormInput } from "./schemas";

// Cœurs des actions de l'agenda, SANS redirection : les actions « Modifier la séance » et
// « Supprimer » les appellent puis redirigent ; l'Assistant IA (lot 4, D-183) les appelle depuis
// executeAssistantAction, après requireOrgAccess. Jamais dans un fichier « use server » (chaque export
// y deviendrait appelable depuis le navigateur).

export function readForm(formData: FormData, kind: string): SessionFormInput {
  const field = (name: string) => String(formData.get(name) ?? "");
  return {
    kind,
    title: field("title"),
    discipline: field("discipline"),
    location: field("location"),
    startsOn: field("startsOn"),
    startTime: field("startTime"),
    durationMinutes: field("durationMinutes"),
    allDay: formData.get("allDay") === "on",
    alerts: field("alerts"),
    repeatsWeekly: formData.get("repeatsWeekly") === "on",
    endsOn: field("endsOn"),
    recurrence: field("recurrence"),
    athleteId: field("athleteId"),
    athleteIds: formData.getAll("athleteIds").map(String),
    newClient: formData.get("newClient") === "on",
    newAthleteName: field("newAthleteName"),
    notes: field("notes"),
    price: field("price"),
    applyVat: formData.get("applyVat") === "on",
    vatRate: field("vatRate"),
    vatIncluded: formData.get("vatIncluded") === "on",
    paymentMethod: field("paymentMethod"),
  };
}

// Les sportifs choisis doivent être des fiches NON archivées de cette organisation (jamais le navigateur).
export async function allBelongToOrg(
  organizationId: string,
  athleteIds: string[],
): Promise<boolean> {
  if (athleteIds.length === 0) return true;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("athlete_profiles")
    .select("id")
    .eq("organization_id", organizationId)
    .neq("status", "archived")
    .in("id", athleteIds);
  return !error && (data ?? []).length === athleteIds.length;
}

// Le type (individuelle ou collective) et le sportif d'une séance ne changent plus dès qu'un paiement
// est noté pour elle (il appartient à qui a payé ; la base le refuse aussi) ou qu'un programme publié
// la relie (ses séances « avec le coach » sont celles de ce sportif). null : le changement est permis.
// Même texte dans la fenêtre de la séance et dans le refus de l'action.
export function personLockText(paymentCount: number, linked: { title: string }[]): string | null {
  if (paymentCount > 0) {
    return "Un paiement est noté pour cette séance : son type et son sportif ne changent plus.";
  }
  if (linked.length === 0) return null;
  return `Reliée ${linked.length > 1 ? "aux programmes" : "au programme"} ${linked
    .map((program) => `« ${program.title} »`)
    .join(", ")} : son type et son sportif ne changent pas.`;
}

export async function personChangeRefusal(
  orgId: string,
  sessionId: string,
): Promise<string | null> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("athlete_payments")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("session_id", sessionId);
  if (error) return "La séance n'a pas pu être enregistrée. Réessaie.";
  if ((count ?? 0) > 0) return personLockText(count ?? 0, []);
  return personLockText(0, await listProgramsLinkedToCoachSession(orgId, sessionId));
}

// « Modifier la séance » : toute la séance (toute la série si elle se répète), d'après le formulaire.
// Avec `personChange` (fenêtre de la séance, 28/11/2026), le type et le sportif peuvent changer aussi,
// revérifiés ici (personChangeRefusal) ; sinon (Assistant IA), ils restent ceux de la séance.
export async function saveSessionChanges(
  orgId: string,
  userId: string,
  session: CoachSession,
  formData: FormData,
  options: { personChange?: boolean } = {},
): Promise<{ ok: true } | { ok: false; error: string; values: SessionFormInput }> {
  const asked = String(formData.get("kind") ?? "");
  const kind =
    options.personChange === true && (asked === "individual" || asked === "group")
      ? asked
      : session.kind;
  const kindChanged = kind !== session.kind;
  const input = readForm(formData, kind);
  const currentAthlete = session.kind === "individual" ? (session.athletes[0]?.id ?? "") : "";
  // Individuelle : le sportif choisi (obligatoire si elle était collective), sinon le sien.
  const athleteChanged =
    kind === "individual" &&
    options.personChange === true &&
    input.athleteId !== "" &&
    input.athleteId !== currentAthlete;
  if (kind === "individual") {
    if (!athleteChanged) input.athleteId = currentAthlete;
    input.newClient = false;
  }
  const fail = (error: string) => ({ ok: false as const, error, values: input });

  const parsed = parseSessionForm(input);
  if (!parsed.ok) return fail(parsed.error);
  const enrolled = session.kind === "group" ? session.athletes.map((athlete) => athlete.id) : [];
  if (!(await allBelongToOrg(orgId, newlyAddedAthletes(enrolled, parsed.athleteIds)))) {
    return fail("Sportif introuvable dans ton organisation.");
  }
  if (athleteChanged || kindChanged) {
    const refusal = await personChangeRefusal(orgId, session.id);
    if (refusal) return fail(refusal);
    if (athleteChanged && !(await allBelongToOrg(orgId, [input.athleteId]))) {
      return fail("Sportif introuvable dans ton organisation.");
    }
  }

  const supabase = await createClient();
  const v = parsed.values;
  // Seulement les colonnes modifiables. Le type change par change_session_kind (avec les inscrits) ;
  // le sportif seul, ici.
  const changes = {
    ...(athleteChanged && !kindChanged ? { athlete_id: input.athleteId } : {}),
    title: v.title,
    discipline: v.discipline,
    location: v.location,
    starts_on: v.starts_on,
    start_time: v.start_time,
    duration_minutes: v.duration_minutes,
    all_day: v.all_day,
    alerts: v.alerts,
    repeats_weekly: v.repeats_weekly,
    recurrence: v.recurrence,
    ends_on: v.ends_on,
    notes: v.notes,
    price_cents: v.price_cents,
    price_vat_included: v.price_vat_included,
    vat_rate: v.vat_rate,
    payment_method: v.payment_method,
  };
  const { error } = await supabase
    .from("coach_sessions")
    .update(changes)
    .eq("id", session.id)
    .eq("organization_id", orgId);
  if (error) return fail("La séance n'a pas pu être enregistrée. Réessaie.");

  if (kindChanged) {
    // La séance et ses inscrits en une seule transaction (migration 20261128140000).
    const { error: kindError } = await supabase.rpc("change_session_kind", {
      p_session_id: session.id,
      p_kind: kind,
      ...(kind === "individual"
        ? { p_athlete_id: input.athleteId }
        : { p_athlete_ids: parsed.athleteIds }),
    });
    if (kindError) {
      return fail(
        kindError.code === "23514"
          ? (personLockText(1, []) ?? "")
          : "La séance est enregistrée, mais son type n'a pas pu changer. Réessaie.",
      );
    }
  } else if (session.kind === "group") {
    const before = new Set(session.athletes.map((athlete) => athlete.id));
    const after = new Set(parsed.athleteIds);
    const removed = [...before].filter((id) => !after.has(id));
    const added = [...after].filter((id) => !before.has(id));
    const results = await Promise.all([
      removed.length > 0
        ? supabase
            .from("coach_session_athletes")
            .delete()
            .eq("session_id", session.id)
            .eq("organization_id", orgId)
            .in("athlete_id", removed)
        : null,
      added.length > 0
        ? supabase.from("coach_session_athletes").insert(
            added.map((athleteId) => ({
              session_id: session.id,
              organization_id: orgId,
              athlete_id: athleteId,
              created_by: userId,
            })),
          )
        : null,
    ]);
    if (results.some((result) => result?.error)) {
      return fail(
        "La séance est enregistrée, mais la liste des inscrits n'a pas pu être mise à jour.",
      );
    }
  }

  revalidatePath(`/coach/o/${orgId}/agenda`);
  return { ok: true };
}

// « Supprimer » : la séance et toutes ses dates ; les paiements déjà notés restent (la base retire
// seulement leur lien). `ok` : une séance de l'organisation a bien été supprimée.
export async function removeCoachSession(
  orgId: string,
  sessionId: string,
): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("coach_sessions")
    .delete()
    .eq("id", sessionId)
    .eq("organization_id", orgId)
    .select("id");
  revalidatePath(`/coach/o/${orgId}/agenda`);
  return { ok: !error && (data ?? []).length > 0 };
}
