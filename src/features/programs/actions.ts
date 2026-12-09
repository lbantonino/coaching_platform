"use server";

import { sessionDiscipline, templateSport } from "@/domain/training/blocks/session";
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  chosenDiscipline,
  type Discipline,
  type ProgramDiscipline,
} from "@/domain/training/discipline";
import { emptySession, programSport, startWeeks } from "@/domain/training/plan-edit";
import { settleDiscipline } from "@/domain/training/program-discipline";
import type { AimDefaults, ProgramGoal } from "@/domain/training/program-plan";
import {
  planFromDraft,
  programDraftSchema,
  programPlanSchema,
  type Phase,
  type ProgramDraft,
  type Week,
} from "@/domain/training/program-plan";
import { buildPublication } from "@/domain/training/program-publication";
import { copyStartDate, freeStartFor, nextMonday } from "@/domain/training/program-status";
import type { FicheSettings } from "@/domain/training/pdf/fiche-settings";
import { resizePlan, sessionsPerWeekFor } from "@/domain/training/program-upgrade";
import {
  MAX_SESSIONS_PER_WEEK,
  sessionBodySchema,
  type SessionBody,
} from "@/domain/training/session-v2";
import { setAthletesStatus } from "@/features/athletes/actions";
import { insertAthlete } from "@/features/athletes/create-athlete";
import { minimalAthleteValues } from "@/features/athletes/new-athlete";
import { quickAthleteName } from "@/features/athletes/quick-name";
import { requireOrgAccess } from "@/features/auth/guards";
import { todayIsoInBrussels } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

import { loadAthleteContext, loadDraft, loadReperes } from "./drafts";
import { checkPublication } from "./publish-check";
import {
  createProgramInputSchema,
  startProgramInputSchema,
  templateKindSchema,
  type CreateProgramInput,
  type StartProgramInput,
} from "./schemas";
import { learnWordSchema } from "./learned-word-schema";
import { savedFicheInputSchema, type SavedFiche } from "./saved-fiches-schema";
import { listSavedFiches } from "./saved-fiches";
import { startAimDefaults } from "./template-use";
import { getProgramTemplate, getSessionTemplate } from "./templates";

// Actions des programmes (D-155). Chaque action revérifie l'identité, l'organisation et la propriété
// (requireOrgAccess), valide ses entrées avec Zod, puis écrit par les fonctions SQL contrôlées
// (programmes) ou sous RLS (modèles). Erreurs typées, sans jamais révéler une autre organisation.

export type ProgramErrorCode =
  "INVALID" | "REVISION_CONFLICT" | "OVERLAP" | "ARCHIVED" | "NOT_FOUND" | "NO_ATHLETE" | "FAILED";

export type ActionFailure = {
  ok: false;
  code: ProgramErrorCode;
  message: string;
  issues?: string[];
};
export type ActionResult<T extends object = object> = ({ ok: true } & T) | ActionFailure;

const fail = (code: ProgramErrorCode, message: string, issues?: string[]): ActionFailure => ({
  ok: false,
  code,
  message,
  ...(issues ? { issues } : {}),
});

// Messages de Zod en français (revue MVP du 13/11, C11) : l'assistant et l'éditeur affichent le
// premier problème tel quel (« Trop grand : nombre doit être <=14 » plutôt que « Too big… »). Passé à
// chaque validation, sans changer la configuration globale de Zod.
const fr = { error: z.locales.fr().localeError };

const invalid = (error: z.ZodError) =>
  fail(
    "INVALID",
    "Certaines informations ne sont pas valides.",
    error.issues.map((issue) => issue.message),
  );

// Codes des fonctions SQL (migration 20261109120100) -> erreurs de l'application.
function fromDatabase(error: { code?: string } | null): ActionFailure {
  switch (error?.code) {
    case "CY409":
      return fail(
        "REVISION_CONFLICT",
        "Le programme a été modifié ailleurs. Recharge la page pour reprendre la dernière version.",
      );
    case "CY410":
      return fail("ARCHIVED", "Ce programme est archivé.");
    // Tranche 5 (migration 20261209140000) : publier sans sportif, changer celui d'un publié.
    case "CY422":
      return fail("NO_ATHLETE", NO_ATHLETE_MESSAGE);
    case "CY423":
      return fail("INVALID", "Le sportif d'un programme publié ne change pas.");
    case "23P01":
      return fail("OVERLAP", "Les dates chevauchent un autre programme publié de ce sportif.");
    case "P0002":
    case "42501":
      return fail("NOT_FOUND", "Programme introuvable.");
    case "23514":
    case "22023":
      return fail("INVALID", "Certaines informations ne sont pas valides.");
    default:
      return fail("FAILED", "L'enregistrement n'a pas abouti. Réessaie.");
  }
}

const NO_ATHLETE_MESSAGE = "Choisis le sportif avant de publier.";

const programsPath = (organizationId: string) => `/coach/o/${organizationId}/programmes`;

function revalidateProgram(organizationId: string, athleteId?: string | null) {
  revalidatePath(programsPath(organizationId), "layout");
  if (athleteId) revalidatePath(`/coach/o/${organizationId}/sportifs/${athleteId}`);
  revalidatePath("/coach");
}

const shortId = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

// Un document déjà validé par Zod, passé tel quel à la base (colonne jsonb).
const toJson = (value: unknown) => value as NonNullable<Json>;

// ---------------------------------------------------------------------------
// Créer un programme (assistant 02) : brouillon révision 1, depuis zéro, un ancien programme du
// sportif ou un modèle (copie : le modèle ne change jamais, BR-10).
// ---------------------------------------------------------------------------
export async function createProgram(
  organizationId: string,
  input: CreateProgramInput,
): Promise<ActionResult<{ programId: string }>> {
  const { membership } = await requireOrgAccess(organizationId);
  const parsed = createProgramInputSchema.safeParse(input, fr);
  if (!parsed.success) return invalid(parsed.error);
  const values = parsed.data;
  const orgId = membership.organizationId;
  const supabase = await createClient();

  // Sans sportif (tranche 5) : les repères restent ceux de la règle, sans valeurs personnelles.
  const athlete = values.athleteId
    ? await loadAthleteContext(supabase, orgId, values.athleteId)
    : null;
  if (values.athleteId && !athlete) return fail("NOT_FOUND", "Sportif introuvable.");
  const aims = {
    vmaKmh: athlete?.vmaKmh ?? null,
    hrMax: athlete?.hrMax ?? null,
    ftpWatts: athlete?.ftpWatts ?? null,
  };

  let base: { weeks: Week[]; phases: Phase[]; fiches?: FicheSettings } = { weeks: [], phases: [] };
  let sourceTemplate: { id: string; version: number } | null = null;
  // Rythme de la source (modèle, ancien programme), C15.
  let sourcePlan: { sessionsPerWeek: number } | null = null;
  if (values.start.kind === "copy") {
    const source = await loadDraft(supabase, orgId, values.start.programId);
    if (!source?.draft || source.program.athleteId !== values.athleteId) {
      return fail("NOT_FOUND", "Programme à copier introuvable.");
    }
    base = resizePlan(source.draft, values.weeksCount, aims);
    sourcePlan = source.draft;
  } else if (values.start.kind === "template") {
    const template = await getProgramTemplate(orgId, values.start.templateId);
    if (!template?.plan) return fail("NOT_FOUND", "Modèle introuvable.");
    base = resizePlan(template.plan, values.weeksCount, aims);
    sourceTemplate = { id: template.id, version: template.version };
    sourcePlan = template.plan;
  } else {
    base = resizePlan({ weeks: [], phases: [] }, values.weeksCount, aims);
  }

  const phases: Phase[] =
    values.phases.length > 0
      ? values.phases.map((phase) => ({ id: shortId("p"), ...phase }))
      : base.phases;
  const weeks: Week[] = base.weeks.map((week) => ({
    ...week,
    scheduling: values.scheduling,
    sessions:
      values.scheduling === "ordered"
        ? week.sessions.map((session) => ({
            ...session,
            fixedDay: undefined,
            fixedTime: undefined,
            moment: undefined,
          }))
        : week.sessions,
  }));

  const draft = programDraftSchema.safeParse(
    {
      schemaVersion: 2,
      title: values.title,
      discipline: values.discipline,
      aimDefaults: values.aimDefaults,
      sessionsPerWeek: sessionsPerWeekFor(values.sessionsPerWeek, sourcePlan),
      phases,
      weeks,
      startDate: values.startDate,
      ...(values.goal ? { goal: values.goal } : {}),
      ...(base.fiches ? { fiches: base.fiches } : {}),
    },
    fr,
  );
  if (!draft.success) return invalid(draft.error);

  const { data: programId, error } = await supabase.rpc("create_program", {
    p_organization_id: orgId,
    // null accepté par la fonction depuis la tranche 5 (le type généré ne le dit pas).
    p_athlete_id: values.athleteId as string,
    p_title: draft.data.title,
    p_discipline: settleDiscipline(draft.data),
    p_start_date: draft.data.startDate,
    p_weeks_count: draft.data.weeks.length,
    p_draft: draft.data as unknown as Json,
    ...(sourceTemplate
      ? {
          p_source_template_id: sourceTemplate.id,
          p_source_template_version: sourceTemplate.version,
        }
      : {}),
  });
  if (error || !programId) return fromDatabase(error);

  revalidateProgram(orgId, values.athleteId);
  return { ok: true, programId };
}

// ---------------------------------------------------------------------------
// Départ (tranche 5, maquette v18) : « Commencer » crée le brouillon (ou le modèle de programme) et
// renvoie l'adresse de l'éditeur. Programme : titre « Nouveau programme » (ou celui de sa source),
// début au prochain lundi, discipline de la source ou « other ». Modèle : titre « Nouveau modèle » (ou
// celui de sa source), sans sportif ni date. Les semaines : startWeeks (plan-edit).
// ---------------------------------------------------------------------------
export async function startProgram(
  organizationId: string,
  input: StartProgramInput,
): Promise<ActionResult<{ href: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const parsed = startProgramInputSchema.safeParse(input, fr);
  if (!parsed.success) return invalid(parsed.error);
  const values = parsed.data;
  const orgId = membership.organizationId;
  const supabase = await createClient();

  // Un modèle n'a pas de sportif : celui de l'adresse est ignoré.
  const athleteId = values.asTemplate ? null : values.athleteId;
  const athlete = athleteId ? await loadAthleteContext(supabase, orgId, athleteId) : null;
  if (athleteId && !athlete) return fail("NOT_FOUND", "Sportif introuvable.");
  const aims = {
    vmaKmh: athlete?.vmaKmh ?? null,
    hrMax: athlete?.hrMax ?? null,
    ftpWatts: athlete?.ftpWatts ?? null,
  };

  let source:
    (Pick<ProgramDraft, "weeks" | "phases" | "fiches"> & { sessionsPerWeek: number }) | null = null;
  let title = values.asTemplate ? "Nouveau modèle" : "Nouveau programme";
  let discipline: ProgramDiscipline = "other";
  let sourceAims: AimDefaults | null = null;
  let sourceTemplate: { id: string; version: number } | null = null;
  if (values.start.kind === "template") {
    const template = await getProgramTemplate(orgId, values.start.templateId);
    if (!template?.plan) return fail("NOT_FOUND", "Modèle introuvable.");
    source = {
      // Ses séances adaptées au sportif ; les semaines en plus sont ajoutées par startWeeks.
      ...resizePlan(template.plan, Math.min(values.weeksCount, template.plan.weeks.length), aims),
      sessionsPerWeek: template.plan.sessionsPerWeek,
    };
    title = template.title;
    discipline = template.plan.discipline;
    sourceAims = template.plan.aimDefaults;
    sourceTemplate = { id: template.id, version: template.version };
  } else if (values.start.kind === "copy") {
    const copied = await loadDraft(supabase, orgId, values.start.programId);
    if (!copied?.draft || !athleteId || copied.program.athleteId !== athleteId) {
      return fail("NOT_FOUND", "Programme à copier introuvable.");
    }
    source = {
      ...resizePlan(copied.draft, Math.min(values.weeksCount, copied.draft.weeks.length), aims),
      sessionsPerWeek: copied.draft.sessionsPerWeek,
    };
    title = copied.draft.title;
    discipline = copied.draft.discipline;
    sourceAims = copied.draft.aimDefaults;
  }
  const aimDefaults = startAimDefaults({
    start: values.start.kind,
    asTemplate: values.asTemplate,
    source: sourceAims,
    athlete: athlete ? { hasLinkedMaxes: athlete.maxByExercise.size > 0 } : undefined,
  });

  const { weeks, phases } = startWeeks(
    {
      scheduling: values.scheduling,
      sessionsPerWeek: values.sessionsPerWeek,
      weeksCount: values.weeksCount,
      sport: programSport(discipline),
    },
    source,
  );
  const plan = {
    schemaVersion: 2 as const,
    title,
    discipline,
    aimDefaults,
    sessionsPerWeek: values.sessionsPerWeek,
    phases,
    weeks,
    // Les fiches du PDF de la source (relecture finale de la tranche 6, I3).
    ...(source?.fiches ? { fiches: source.fiches } : {}),
  };

  if (values.asTemplate) {
    const checked = programPlanSchema.safeParse(plan, fr);
    if (!checked.success) return invalid(checked.error);
    const { data, error } = await supabase
      .from("program_templates")
      .insert({
        organization_id: orgId,
        origin: "coach",
        title: checked.data.title,
        discipline: settleDiscipline(checked.data),
        weeks_count: checked.data.weeks.length,
        sessions_per_week: checked.data.sessionsPerWeek,
        content_json: toJson(checked.data),
        created_by: user.id,
      })
      .select("id")
      .single();
    if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être créé. Réessaie.");
    revalidateProgram(orgId);
    return { ok: true, href: `${programsPath(orgId)}/modeles/${data.id}` };
  }

  // Le prochain lundi, ou le premier lundi libre après les programmes publiés du sportif (B8).
  const monday = nextMonday(todayIsoInBrussels());
  const published = athleteId ? await publishedPeriods(supabase, orgId, athleteId) : [];
  const startDate =
    freeStartFor({ startDate: monday, weeksCount: weeks.length }, published) ?? monday;
  const draft = programDraftSchema.safeParse({ ...plan, startDate }, fr);
  if (!draft.success) return invalid(draft.error);
  const { data: programId, error } = await supabase.rpc("create_program", {
    p_organization_id: orgId,
    // null accepté par la fonction depuis la tranche 5 (le type généré ne le dit pas).
    p_athlete_id: athleteId as string,
    p_title: draft.data.title,
    p_discipline: settleDiscipline(draft.data),
    p_start_date: draft.data.startDate,
    p_weeks_count: draft.data.weeks.length,
    p_draft: draft.data as unknown as Json,
    ...(sourceTemplate
      ? {
          p_source_template_id: sourceTemplate.id,
          p_source_template_version: sourceTemplate.version,
        }
      : {}),
  });
  if (error || !programId) return fromDatabase(error);
  revalidateProgram(orgId, athleteId);
  return { ok: true, href: `${programsPath(orgId)}/${programId}` };
}

// ---------------------------------------------------------------------------
// Enregistrer le brouillon (enregistrement automatique de l'éditeur, « Enregistré »).
// expectedRevision = 0 : premier enregistrement d'un brouillon repris de la version publiée.
// ---------------------------------------------------------------------------
export async function saveDraft(
  organizationId: string,
  programId: string,
  expectedRevision: number,
  draft: unknown,
): Promise<ActionResult<{ revision: number }>> {
  await requireOrgAccess(organizationId);
  if (!z.uuid().safeParse(programId).success) return fail("NOT_FOUND", "Programme introuvable.");
  if (!z.number().int().min(0).safeParse(expectedRevision).success) {
    return fail("INVALID", "Révision invalide.");
  }
  const parsed = programDraftSchema.safeParse(draft, fr);
  if (!parsed.success) return invalid(parsed.error);
  // Une page blanche (« other ») prend la discipline de ses séances écrites (tranche 5) : la colonne
  // (listes, cartes) la reçoit, le brouillon garde « other » (automatique) pour qu'elle suive encore
  // les séances après un rechargement (revue de la tranche 5, I5). La publication la fige.
  const saved = parsed.data;
  const supabase = await createClient();
  const { data: revision, error } = await supabase.rpc("save_program_draft", {
    p_program_id: programId,
    p_expected_revision: expectedRevision,
    p_title: saved.title,
    p_discipline: settleDiscipline(saved),
    p_start_date: saved.startDate,
    p_weeks_count: saved.weeks.length,
    p_draft: saved as unknown as Json,
  });
  if (error || !revision) return fromDatabase(error);
  return { ok: true, revision };
}

// ---------------------------------------------------------------------------
// Publier (08) : vérifier (bloquant ou avertissement), figer les valeurs, créer la version n + 1.
// ---------------------------------------------------------------------------
export async function publishProgram(
  organizationId: string,
  programId: string,
  expectedRevision: number,
): Promise<ActionResult<{ number: number; warnings: string[] }>> {
  const { membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, orgId, programId);
  if (!loaded) return fail("NOT_FOUND", "Programme introuvable.");
  if (loaded.program.status === "archived") return fail("ARCHIVED", "Ce programme est archivé.");
  // Tranche 5 : le sportif se choisit au moment de publier (« Publier pour qui ? »).
  if (!loaded.program.athleteId) return fail("NO_ATHLETE", NO_ATHLETE_MESSAGE);
  if (loaded.revision === 0) return fail("INVALID", "Aucune modification à publier.");
  if (loaded.revision !== expectedRevision) return fromDatabase({ code: "CY409" });
  if (!loaded.draft) return fail("INVALID", "Le brouillon n'est pas lisible.");
  const draft: ProgramDraft = loaded.draft;

  // Les mêmes vérifications que le bandeau de la fiche du sportif (publish-check.ts).
  let checked: Awaited<ReturnType<typeof checkPublication>>;
  try {
    checked = await checkPublication(supabase, orgId, programId, { ...loaded, draft });
  } catch {
    return fail("FAILED", "La vérification n'a pas abouti. Réessaie.");
  }
  if (!checked) return fail("NOT_FOUND", "Sportif introuvable.");
  const { issues, context } = checked;
  const blocking = issues.filter((issue) => issue.level === "blocking");
  if (blocking.length > 0) {
    return fail(
      blocking.some((issue) => issue.code === "overlap") ? "OVERLAP" : "INVALID",
      blocking[0]?.message ?? "Le programme ne peut pas être publié.",
      blocking.map((issue) => issue.message),
    );
  }

  let reperes: Awaited<ReturnType<typeof loadReperes>>;
  try {
    reperes = await loadReperes(supabase, context);
  } catch {
    return fail("FAILED", "La vérification n'a pas abouti. Réessaie.");
  }
  const publication = buildPublication(draft, context, reperes);
  const { data: number, error } = await supabase.rpc("publish_program", {
    p_program_id: programId,
    p_expected_revision: expectedRevision,
    p_title: publication.title,
    p_discipline: publication.discipline,
    p_start_date: publication.startDate,
    p_weeks_count: publication.weeksCount,
    p_snapshot: publication.snapshot as unknown as Json,
    p_sessions: publication.sessions as unknown as Json,
  });
  if (error || !number) return fromDatabase(error);

  revalidateProgram(orgId, loaded.program.athleteId);
  return {
    ok: true,
    number,
    warnings: issues.filter((issue) => issue.level === "warning").map((issue) => issue.message),
  };
}

// ---------------------------------------------------------------------------
// « Pour qui ? » et « Publier pour qui ? » (tranche 5) : poser, changer ou retirer (null) le sportif
// d'un programme jamais publié. La base refuse un programme publié (CY423), archivé (CY410), d'une
// autre organisation (P0002) et un sportif d'une autre organisation (clé étrangère).
// ---------------------------------------------------------------------------
export async function setProgramAthlete(
  organizationId: string,
  programId: string,
  athleteId: string | null,
): Promise<ActionResult<{ startDate: string | null }>> {
  const { membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  if (!z.uuid().safeParse(programId).success) return fail("NOT_FOUND", "Programme introuvable.");
  if (athleteId !== null && !z.uuid().safeParse(athleteId).success) {
    return fail("NOT_FOUND", "Sportif introuvable.");
  }
  const supabase = await createClient();
  const { data: row } = await supabase
    .from("programs")
    .select("athlete_id")
    .eq("organization_id", orgId)
    .eq("id", programId)
    .maybeSingle();
  if (!row) return fail("NOT_FOUND", "Programme introuvable.");
  const { error } = await supabase.rpc("set_program_athlete", {
    p_program_id: programId,
    // null retire le sportif (le type généré ne le dit pas).
    p_athlete_id: athleteId as string,
  });
  if (error?.code === "23503") return fail("NOT_FOUND", "Sportif introuvable.");
  if (error) return fromDatabase(error);
  revalidateProgram(orgId, row.athlete_id);
  if (athleteId) revalidatePath(`/coach/o/${orgId}/sportifs/${athleteId}`);
  // B8 (revue de la tranche 5, I4) : si les dates du brouillon chevauchent un programme publié du
  // sportif, l'éditeur reçoit le premier lundi libre et l'enregistre avec le reste du brouillon.
  let startDate: string | null = null;
  if (athleteId) {
    const loaded = await loadDraft(supabase, orgId, programId);
    if (loaded?.draft) {
      startDate = freeStartFor(
        { startDate: loaded.draft.startDate, weeksCount: loaded.draft.weeks.length },
        await publishedPeriods(supabase, orgId, athleteId, programId),
      );
    }
  }
  return { ok: true, startDate };
}

// Les programmes publiés d'un sportif (sauf `except`), pour ne pas les chevaucher (C-8, B8).
async function publishedPeriods(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  athleteId: string,
  except?: string,
): Promise<{ startDate: string; weeksCount: number }[]> {
  let query = supabase
    .from("programs")
    .select("start_date, weeks_count")
    .eq("organization_id", organizationId)
    .eq("athlete_id", athleteId)
    .eq("status", "published");
  if (except) query = query.neq("id", except);
  const { data } = await query;
  return (data ?? []).map((row) => ({ startDate: row.start_date, weeksCount: row.weeks_count }));
}

// Le nom tapé dans « Pour qui ? » devient une fiche « à compléter », puis le sportif du programme ;
// si la pose échoue, la fiche est archivée.
export async function setProgramNewAthlete(
  organizationId: string,
  programId: string,
  name: string,
): Promise<ActionResult<{ athleteId: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const named = quickAthleteName(String(name ?? ""));
  if (!named.ok) return fail("INVALID", named.error, [named.error]);
  if (!z.uuid().safeParse(programId).success) return fail("NOT_FOUND", "Programme introuvable.");
  const supabase = await createClient();
  if (!(await inOrganization(supabase, orgId, programId))) {
    return fail("NOT_FOUND", "Programme introuvable.");
  }
  const created = await insertAthlete(
    orgId,
    user.id,
    minimalAthleteValues(named.firstName, named.lastName),
  );
  if (!created.ok) return fail("INVALID", created.error, [created.error]);
  const set = await setProgramAthlete(orgId, programId, created.id);
  if (!set.ok) {
    await setAthletesStatus(orgId, [created.id], "archived");
    return set;
  }
  revalidatePath(`/coach/o/${orgId}/sportifs`, "layout");
  return { ok: true, athleteId: created.id };
}

// Le programme appartient-il à l'organisation passée ? (Un coach membre de deux organisations ne
// touche pas, depuis l'une, un programme de l'autre : relecture du 16/11.)
async function inOrganization(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  programId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("programs")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("id", programId)
    .maybeSingle();
  return data !== null;
}

export async function archiveProgram(
  organizationId: string,
  programId: string,
): Promise<ActionResult> {
  const { membership } = await requireOrgAccess(organizationId);
  if (!z.uuid().safeParse(programId).success) return fail("NOT_FOUND", "Programme introuvable.");
  const supabase = await createClient();
  if (!(await inOrganization(supabase, membership.organizationId, programId))) {
    return fail("NOT_FOUND", "Programme introuvable.");
  }
  const { error } = await supabase.rpc("archive_program", { p_program_id: programId });
  if (error) return fromDatabase(error);
  revalidateProgram(membership.organizationId);
  return { ok: true };
}

// « Supprimer » (demande d'Antonino du 16/11 : depuis la carte d'un programme) : définitif, le
// programme, son brouillon et ses versions publiées disparaissent (delete_program, membre de
// l'organisation ; cascade dans la base).
export async function deleteProgram(
  organizationId: string,
  programId: string,
): Promise<ActionResult> {
  const { membership } = await requireOrgAccess(organizationId);
  if (!z.uuid().safeParse(programId).success) return fail("NOT_FOUND", "Programme introuvable.");
  const supabase = await createClient();
  const { data: row } = await supabase
    .from("programs")
    .select("athlete_id")
    .eq("organization_id", membership.organizationId)
    .eq("id", programId)
    .maybeSingle();
  // Le programme doit être celui de CETTE organisation (relecture du 16/11), revérifié dans la base.
  if (!row) return fail("NOT_FOUND", "Programme introuvable.");
  const { error } = await supabase.rpc("delete_program", {
    p_organization_id: membership.organizationId,
    p_program_id: programId,
  });
  if (error) return fromDatabase(error);
  revalidateProgram(membership.organizationId, row?.athlete_id);
  return { ok: true };
}

// Les réglages d'un programme pour les fenêtres de sa carte (« ⋯ » de la page Programmes et de la
// fiche, 16/11) : les mêmes valeurs que l'éditeur lit dans son brouillon.
export type ProgramSettings = {
  title: string;
  // null : pas encore de discipline (« other », tranche 5).
  discipline: Discipline | null;
  startDate: string;
  weeksCount: number;
  goal: ProgramGoal | null;
  hyrox: boolean;
  published: boolean;
  // Programmes publiés du même sportif (avertissement de chevauchement des dates).
  others: { title: string; startDate: string; weeksCount: number }[];
  // Révision du brouillon lue à l'ouverture : l'enregistrement la revérifie (relecture du 16/11 : une
  // fenêtre ouverte avant un changement fait ailleurs ne l'écrase pas en silence).
  revision: number;
};

export async function loadProgramSettings(
  organizationId: string,
  programId: string,
): Promise<ActionResult<{ settings: ProgramSettings }>> {
  const { membership } = await requireOrgAccess(organizationId);
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, membership.organizationId, programId);
  if (!loaded?.draft) return fail("NOT_FOUND", "Programme introuvable.");
  const { draft, program } = loaded;
  // Sans sportif : aucun autre programme publié à comparer.
  const { data: others } = program.athleteId
    ? await supabase
        .from("programs")
        .select("title, start_date, weeks_count")
        .eq("organization_id", membership.organizationId)
        .eq("athlete_id", program.athleteId)
        .eq("status", "published")
        .neq("id", program.id)
    : { data: [] };
  return {
    ok: true,
    settings: {
      title: draft.title,
      discipline: chosenDiscipline(draft.discipline),
      startDate: draft.startDate,
      weeksCount: draft.weeks.length,
      goal: draft.goal ?? null,
      hyrox:
        draft.discipline === "hyrox" ||
        draft.weeks.some((week) =>
          week.sessions.some((s) => sessionDiscipline(s.content) === "hyrox"),
        ),
      published: loaded.activePublication !== null,
      others: (others ?? []).map((row) => ({
        title: row.title,
        startDate: row.start_date,
        weeksCount: row.weeks_count,
      })),
      revision: loaded.revision,
    },
  };
}

// Modifier un réglage depuis la carte : le brouillon RELU, la même modification que l'éditeur, le même
// enregistrement (saveDraft revérifie la révision dans la base). Un programme archivé ne se modifie pas.
export async function updateProgramSettings(
  organizationId: string,
  programId: string,
  expectedRevision: number,
  change:
    | { title: string }
    | { discipline: Discipline }
    | { startDate: string }
    | { goal: ProgramGoal | null },
): Promise<ActionResult> {
  const { membership } = await requireOrgAccess(organizationId);
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, membership.organizationId, programId);
  if (!loaded?.draft) return fail("NOT_FOUND", "Programme introuvable.");
  if (loaded.program.status === "archived") {
    return fail("INVALID", "Ce programme est archivé : désarchive-le pour le modifier.");
  }
  // Changé ailleurs depuis l'ouverture de la fenêtre : rien n'est écrasé.
  if (loaded.revision !== expectedRevision) return fromDatabase({ code: "CY409" });
  const next = { ...loaded.draft, ...("goal" in change ? {} : change) };
  if ("goal" in change) {
    // Sans objectif : la clé disparaît du brouillon (comme « Retirer l'objectif » dans l'éditeur).
    if (change.goal) next.goal = change.goal;
    else delete next.goal;
  }
  const saved = await saveDraft(membership.organizationId, programId, loaded.revision, next);
  if (!saved.ok) return saved;
  revalidateProgram(membership.organizationId, loaded.program.athleteId);
  return { ok: true };
}

// « Désarchiver » (phase 4, décision d'Antonino du 10/11) : le programme reprend son état d'avant
// (brouillon, ou publié avec sa version), sauf s'il chevaucherait un autre programme publié (C-8).
export async function unarchiveProgram(
  organizationId: string,
  programId: string,
): Promise<ActionResult<{ status: "draft" | "published" }>> {
  const { membership } = await requireOrgAccess(organizationId);
  if (!z.uuid().safeParse(programId).success) return fail("NOT_FOUND", "Programme introuvable.");
  const supabase = await createClient();
  if (!(await inOrganization(supabase, membership.organizationId, programId))) {
    return fail("NOT_FOUND", "Programme introuvable.");
  }
  const { data, error } = await supabase.rpc("unarchive_program", { p_program_id: programId });
  if (error) {
    return error.code === "23P01"
      ? fail(
          "OVERLAP",
          "Un autre programme publié de ce sportif occupe déjà ces dates : archive-le ou change ses dates d'abord.",
        )
      : fromDatabase(error);
  }
  revalidateProgram(membership.organizationId);
  return { ok: true, status: data === "draft" ? "draft" : "published" };
}

// « Dupliquer le programme » : un nouveau brouillon pour le même sportif, qui commence le lundi après
// la fin de l'original (revue MVP du 13/11, C3 : aux mêmes dates, la copie ne pouvait jamais être
// publiée, et ses dates ne se changeaient pas). Les rendez-vous du coach ne se copient pas.
export async function duplicateProgram(
  organizationId: string,
  programId: string,
): Promise<ActionResult<{ programId: string }>> {
  const { membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, orgId, programId);
  if (!loaded?.draft) return fail("NOT_FOUND", "Programme introuvable.");
  const title = `${loaded.draft.title} (copie)`.slice(0, 120);
  const startDate = copyStartDate(
    { startDate: loaded.draft.startDate, weeksCount: loaded.draft.weeks.length },
    todayIsoInBrussels(),
  );
  const copied = programDraftSchema.safeParse(
    {
      ...loaded.draft,
      ...resizePlan(loaded.draft, loaded.draft.weeks.length, { vmaKmh: null, hrMax: null }),
      title,
      startDate,
    },
    fr,
  );
  if (!copied.success) return invalid(copied.error);
  const draft = copied.data;
  const { data: newId, error } = await supabase.rpc("create_program", {
    p_organization_id: orgId,
    p_athlete_id: loaded.program.athleteId as string,
    p_title: title,
    p_discipline: settleDiscipline(draft),
    p_start_date: draft.startDate,
    p_weeks_count: draft.weeks.length,
    p_draft: draft as unknown as Json,
  });
  if (error || !newId) return fromDatabase(error);
  revalidateProgram(orgId, loaded.program.athleteId);
  return { ok: true, programId: newId };
}

// ---------------------------------------------------------------------------
// Modèles (D-154) : enregistrer comme modèle, dupliquer un modèle Coory dans Mes modèles, modifier,
// archiver. Jamais d'écriture sur un modèle Coory (RLS).
// ---------------------------------------------------------------------------
const templateTitle = z.string().trim().min(1).max(120);

export async function saveProgramAsTemplate(
  organizationId: string,
  programId: string,
  title: string,
): Promise<ActionResult<{ templateId: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const name = templateTitle.safeParse(title, fr);
  if (!name.success) return invalid(name.error);
  const supabase = await createClient();
  const loaded = await loadDraft(supabase, orgId, programId);
  if (!loaded?.draft) return fail("NOT_FOUND", "Programme introuvable.");
  const plan = programPlanSchema.safeParse(
    { ...planFromDraft(loaded.draft), title: name.data },
    fr,
  );
  if (!plan.success) return invalid(plan.error);

  const { data, error } = await supabase
    .from("program_templates")
    .insert({
      organization_id: orgId,
      origin: "coach",
      title: plan.data.title,
      discipline: settleDiscipline(plan.data),
      weeks_count: plan.data.weeks.length,
      sessions_per_week: plan.data.sessionsPerWeek,
      content_json: toJson(plan.data),
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être enregistré. Réessaie.");
  revalidateProgram(orgId);
  return { ok: true, templateId: data.id };
}

export async function saveSessionAsTemplate(
  organizationId: string,
  session: unknown,
  title: string,
): Promise<ActionResult<{ templateId: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const name = templateTitle.safeParse(title, fr);
  if (!name.success) return invalid(name.error);
  // Seul le contenu de la séance devient un modèle : ni jour, ni rendez-vous, ni identifiant.
  const body = sessionBodySchema.safeParse(session, fr);
  if (!body.success) return invalid(body.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("session_templates")
    .insert({
      organization_id: orgId,
      origin: "coach",
      title: name.data,
      discipline: templateSport(body.data.content),
      session_type: body.data.sessionType,
      content_json: toJson({ ...body.data, title: name.data }),
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être enregistré. Réessaie.");
  revalidateProgram(orgId);
  return { ok: true, templateId: data.id };
}

// « Nouveau modèle de séance » (tranche 5, onglet « Modèles de séance ») : un modèle vide, en blocs,
// titré « Nouveau modèle » ; il s'écrit ensuite dans son éditeur.
export async function createSessionTemplate(
  organizationId: string,
): Promise<ActionResult<{ templateId: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const body: SessionBody = { ...emptySession("running"), title: "Nouveau modèle" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("session_templates")
    .insert({
      organization_id: orgId,
      origin: "coach",
      title: body.title,
      discipline: templateSport(body.content),
      session_type: body.sessionType,
      content_json: toJson(body),
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être créé. Réessaie.");
  revalidateProgram(orgId);
  return { ok: true, templateId: data.id };
}

// « Coory le retient » (tranche 3) : un mot inconnu de la barre d'écriture (« Padel ») devient un sport
// ou un exercice pour toute l'organisation ; « Créer l'exercice » et un sport écrit à la main aussi.
// Une réponse plus récente remplace l'ancienne.
export async function learnWord(
  organizationId: string,
  word: unknown,
): Promise<ActionResult<{ key: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const parsed = learnWordSchema.safeParse(word, fr);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("learned_words").upsert(
    {
      organization_id: orgId,
      key: parsed.data.key,
      kind: parsed.data.kind,
      name: parsed.data.name,
      created_by: user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "organization_id,key" },
  );
  if (error) return fail("FAILED", "Coory n'a pas pu retenir ce mot. Réessaie.");
  return { ok: true, key: parsed.data.key };
}

// « Mes fiches enregistrées » (tranche 6) : garder une fiche du PDF pour d'autres programmes, la relire
// depuis la feuille « Fiches du PDF », l'oublier. Le programme garde sa propre copie dans son plan.
export async function readSavedFiches(organizationId: string): Promise<SavedFiche[]> {
  const { membership } = await requireOrgAccess(organizationId);
  try {
    return await listSavedFiches(membership.organizationId);
  } catch {
    return [];
  }
}

export async function saveFiche(
  organizationId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const parsed = savedFicheInputSchema.safeParse(input, fr);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_fiches")
    .insert({
      organization_id: membership.organizationId,
      title: parsed.data.title,
      body: parsed.data.text,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("FAILED", "La fiche n'a pas pu être gardée. Réessaie.");
  return { ok: true, id: data.id };
}

export async function deleteSavedFiche(organizationId: string, id: string): Promise<ActionResult> {
  const { membership } = await requireOrgAccess(organizationId);
  if (!z.uuid().safeParse(id).success) return fail("NOT_FOUND", "Fiche introuvable.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_fiches")
    .delete()
    .eq("organization_id", membership.organizationId)
    .eq("id", id)
    .select("id");
  if (error) return fail("FAILED", "La fiche n'a pas pu être supprimée. Réessaie.");
  if (!data || data.length === 0) return fail("NOT_FOUND", "Fiche introuvable.");
  return { ok: true };
}

// « Dupliquer dans Mes modèles » (un modèle Coory, ou un des siens).
export async function duplicateTemplate(
  organizationId: string,
  kind: unknown,
  templateId: string,
): Promise<ActionResult<{ templateId: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const parsedKind = templateKindSchema.safeParse(kind, fr);
  if (!parsedKind.success) return invalid(parsedKind.error);
  const supabase = await createClient();

  if (parsedKind.data === "program") {
    const template = await getProgramTemplate(orgId, templateId);
    if (!template?.plan) return fail("NOT_FOUND", "Modèle introuvable.");
    const { data, error } = await supabase
      .from("program_templates")
      .insert({
        organization_id: orgId,
        origin: "coach",
        title: template.title,
        discipline: settleDiscipline(template.plan),
        weeks_count: template.plan.weeks.length,
        sessions_per_week: template.plan.sessionsPerWeek,
        content_json: toJson(template.plan),
        created_by: user.id,
      })
      .select("id")
      .single();
    if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être dupliqué. Réessaie.");
    revalidateProgram(orgId);
    return { ok: true, templateId: data.id };
  }

  const template = await getSessionTemplate(orgId, templateId);
  if (!template?.session) return fail("NOT_FOUND", "Modèle introuvable.");
  const { data, error } = await supabase
    .from("session_templates")
    .insert({
      organization_id: orgId,
      origin: "coach",
      title: template.title,
      discipline: templateSport(template.session.content),
      session_type: template.session.sessionType,
      content_json: toJson(template.session),
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être dupliqué. Réessaie.");
  revalidateProgram(orgId);
  return { ok: true, templateId: data.id };
}

// Modifier un de Mes modèles. La version attendue évite d'écraser une modification faite ailleurs.
export async function updateTemplate(
  organizationId: string,
  kind: unknown,
  templateId: string,
  expectedVersion: number,
  content: unknown,
): Promise<ActionResult<{ version: number }>> {
  const { membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const parsedKind = templateKindSchema.safeParse(kind, fr);
  if (!parsedKind.success) return invalid(parsedKind.error);
  if (!z.uuid().safeParse(templateId).success) return fail("NOT_FOUND", "Modèle introuvable.");
  if (!z.number().int().min(1).safeParse(expectedVersion).success)
    return fail("INVALID", "Version invalide.");
  const supabase = await createClient();

  let query;
  if (parsedKind.data === "program") {
    const plan = programPlanSchema.safeParse(content, fr);
    if (!plan.success) return invalid(plan.error);
    query = await supabase
      .from("program_templates")
      .update({
        title: plan.data.title,
        discipline: settleDiscipline(plan.data),
        weeks_count: plan.data.weeks.length,
        sessions_per_week: plan.data.sessionsPerWeek,
        content_json: toJson(plan.data),
      })
      .eq("id", templateId)
      .eq("organization_id", orgId)
      .eq("version", expectedVersion)
      .select("version");
  } else {
    const body = sessionBodySchema.safeParse(content, fr);
    if (!body.success) return invalid(body.error);
    query = await supabase
      .from("session_templates")
      .update({
        title: body.data.title,
        discipline: templateSport(body.data.content),
        session_type: body.data.sessionType,
        content_json: toJson(body.data),
      })
      .eq("id", templateId)
      .eq("organization_id", orgId)
      .eq("version", expectedVersion)
      .select("version");
  }
  const { data, error } = query;
  if (error) return fail("FAILED", "Le modèle n'a pas pu être enregistré. Réessaie.");
  const version = data?.[0]?.version;
  if (version === undefined) {
    return fail("REVISION_CONFLICT", "Ce modèle a été modifié ailleurs, ou n'est pas modifiable.");
  }
  revalidateProgram(orgId);
  return { ok: true, version };
}

export async function archiveTemplate(
  organizationId: string,
  kind: unknown,
  templateId: string,
): Promise<ActionResult> {
  const { membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const parsedKind = templateKindSchema.safeParse(kind, fr);
  if (!parsedKind.success) return invalid(parsedKind.error);
  if (!z.uuid().safeParse(templateId).success) return fail("NOT_FOUND", "Modèle introuvable.");
  const supabase = await createClient();
  const table = parsedKind.data === "program" ? "program_templates" : "session_templates";
  const { data, error } = await supabase
    .from(table)
    .update({ archived_at: new Date().toISOString() })
    .eq("id", templateId)
    .eq("organization_id", orgId)
    .is("archived_at", null)
    .select("id");
  if (error) return fail("FAILED", "Le modèle n'a pas pu être archivé. Réessaie.");
  if (!data?.length) return fail("NOT_FOUND", "Modèle introuvable.");
  revalidateProgram(orgId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// « Nouveau modèle » (onglet Modèles, [P] accepté le 09/11/2026) : l'assistant sans sportif ni dates,
// qui crée un de Mes modèles (vide, ou copie d'un autre modèle) puis l'ouvre dans l'éditeur.
// ---------------------------------------------------------------------------
const createTemplateInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  // D-177 : « Hybride » aussi, comme pour un programme.
  discipline: z.enum(["running", "strength", "hyrox", "hybrid"]),
  aimDefaults: z.object({ running: z.enum(["pace", "hr"]), strength: z.enum(["kg", "pct"]) }),
  weeksCount: z.number().int().min(1).max(52),
  sessionsPerWeek: z.number().int().min(1).max(MAX_SESSIONS_PER_WEEK),
  phases: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        weekFrom: z.number().int().min(1),
        weekTo: z.number().int().min(1),
      }),
    )
    .max(12),
  scheduling: z.enum(["ordered", "fixed"]),
  start: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("blank") }),
    z.object({ kind: z.literal("template"), templateId: z.uuid() }),
  ]),
});

export async function createProgramTemplate(
  organizationId: string,
  input: z.input<typeof createTemplateInputSchema>,
): Promise<ActionResult<{ templateId: string }>> {
  const { user, membership } = await requireOrgAccess(organizationId);
  const orgId = membership.organizationId;
  const parsed = createTemplateInputSchema.safeParse(input, fr);
  if (!parsed.success) return invalid(parsed.error);
  const values = parsed.data;

  let base: { weeks: Week[]; phases: Phase[]; fiches?: FicheSettings } = resizePlan(
    { weeks: [], phases: [] },
    values.weeksCount,
    { vmaKmh: null, hrMax: null },
  );
  if (values.start.kind === "template") {
    const template = await getProgramTemplate(orgId, values.start.templateId);
    if (!template?.plan) return fail("NOT_FOUND", "Modèle introuvable.");
    base = resizePlan(template.plan, values.weeksCount, { vmaKmh: null, hrMax: null });
  }
  const plan = programPlanSchema.safeParse(
    {
      schemaVersion: 2,
      title: values.title,
      discipline: values.discipline,
      aimDefaults: values.aimDefaults,
      sessionsPerWeek: values.sessionsPerWeek,
      phases:
        values.phases.length > 0
          ? values.phases.map((phase) => ({ id: shortId("p"), ...phase }))
          : base.phases,
      weeks: base.weeks.map((week) => ({
        ...week,
        scheduling: values.scheduling,
        sessions:
          values.scheduling === "ordered"
            ? week.sessions.map((session) => ({
                ...session,
                fixedDay: undefined,
                fixedTime: undefined,
                moment: undefined,
              }))
            : week.sessions,
      })),
      ...(base.fiches ? { fiches: base.fiches } : {}),
    },
    fr,
  );
  if (!plan.success) return invalid(plan.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("program_templates")
    .insert({
      organization_id: orgId,
      origin: "coach",
      title: plan.data.title,
      discipline: settleDiscipline(plan.data),
      weeks_count: plan.data.weeks.length,
      sessions_per_week: plan.data.sessionsPerWeek,
      content_json: toJson(plan.data),
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("FAILED", "Le modèle n'a pas pu être créé. Réessaie.");
  revalidateProgram(orgId);
  return { ok: true, templateId: data.id };
}
