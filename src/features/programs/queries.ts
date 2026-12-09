import "server-only";

import { z } from "zod";

import type { ProgramDiscipline } from "@/domain/training/discipline";
import type { HyroxDivision } from "@/domain/training/program-plan";
import { readStoredSession, type ReadSession } from "@/domain/training/blocks/from-v2";
import {
  EMPTY_FICHES,
  type FicheSettings,
  type PublishedReperes,
} from "@/domain/training/pdf/fiche-settings";
import { readPublicationSnapshot } from "@/domain/training/publication-snapshot";
import { blocksHeadline } from "@/domain/training/blocks/text";
import { weekdayOf } from "@/domain/training/scheduling";
import type { SessionMoment, Weekday } from "@/domain/training/session-v2";
import {
  orderForDashboard,
  pickCurrentProgram,
  programListStatus,
  programTiming,
  type ProgramListStatus,
  type ProgramTiming,
} from "@/domain/training/program-status";
import { findCoachMeeting, type MeetingSource } from "@/features/agenda/coach-meeting";
import { addDays } from "@/features/agenda/items";
import { listSessions } from "@/features/sessions/queries";
import { formatDayMonth, todayIsoInBrussels } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

// Programme publié d'un sportif (D-46, tranche 1) : ce que le sportif suit, lu depuis la publication
// ACTIVE (version figée), jamais depuis un brouillon. Une séance n'a pas de jour : une semaine (lundi →
// dimanche, calculée depuis la date de début) et un numéro de séance.

export type ProgramSessionCard = {
  id: string;
  // Clé de la séance dans le programme (la même dans le brouillon : « Modifier la séance »).
  key: string;
  weekIndex: number;
  slotIndex: number;
  // La séance figée, lue en blocs quelle que soit sa version (v1, v2 ou v3) : cartes, fiches PDF.
  session: ReadSession;
  // Résumé d'une ligne (« 65 min · zone 2 », « 5 × 2 min · ≈ 45 min ») et jour : fixé (jours fixes)
  // ou celui du rendez-vous du coach ; null en « dans l'ordre ».
  headline: string;
  day: Weekday | null;
  time: string | null;
  // Moment choisi par le coach quand le jour a plusieurs séances (D-164) ; null sinon.
  moment: SessionMoment | null;
  // Date du rendez-vous du coach tel qu'il est dans l'agenda (revue MVP du 13/11, B3 et B4).
  coachDate: string | null;
  // Séance faite avec le coach : son rendez-vous RÉEL de la semaine (agenda), ou « supprimé » (la
  // séance encadrée n'existe plus), ou « absent » (pas de date cette semaine-là) ; null sinon.
  coach: {
    sessionId: string;
    status: "ok" | "deleted" | "absent";
    moved: boolean;
  } | null;
};

export type ProgramWeek = {
  index: number;
  // Phase de la semaine (« Préparation », « Allègement »…), si le coach l'a nommée.
  label: string | null;
  light: boolean;
  // Jours fixés par le coach (03b) ; sinon « dans l'ordre », le sportif choisit ses jours.
  fixed: boolean;
  monday: string;
  sunday: string;
  sessions: ProgramSessionCard[];
};

export type AthleteProgram = {
  id: string;
  title: string;
  goal: string | null;
  startDate: string;
  weeksCount: number;
  publicationNumber: number;
  publishedAt: string;
  // En cours, à venir ou terminé, à la date du jour (revue MVP du 13/11, B1 et B2).
  timing: ProgramTiming;
  // « other » : une version publiée en sports libres (vélo, natation…, tranche 5).
  discipline: ProgramDiscipline | null;
  // Séances par semaine prévues à la création (v2) ; null en v1.
  sessionsPerWeek: number | null;
  // Objectif de course du programme (« HYROX Gand · 13 déc. · Open Femmes »).
  race: { name: string; date: string | null; division: HyroxDivision | null } | null;
  // Coach qui a créé le programme (signature des conseils sur la page d'une séance).
  createdBy: string | null;
  weeks: ProgramWeek[];
};

// Programme publié du sportif, dans une organisation DÉJÀ vérifiée (requireOrgAccess) ; null s'il n'y
// en a pas. Depuis C-8 (09/11/2026), un sportif peut en avoir un « En cours » et un « À venir » : on
// montre celui en cours, sinon le prochain. Les séances illisibles (contenu mal formé) sont écartées
// plutôt qu'affichées de travers ; la v1 (texte) et la v2 (structurée) se lisent toutes les deux.
export async function getAthleteProgram(
  organizationId: string,
  athleteId: string,
  today: string = todayIsoInBrussels(),
): Promise<AthleteProgram | null> {
  const supabase = await createClient();
  const { data: programs, error } = await supabase
    .from("programs")
    .select(
      "id, title, goal, start_date, weeks_count, created_by, active_publication_id, program_publications!programs_active_publication_fkey ( id, number, published_at, snapshot_json )",
    )
    .eq("organization_id", organizationId)
    .eq("athlete_id", athleteId)
    .eq("status", "published");
  if (error) throw new Error("Lecture du programme impossible.");
  const program = pickCurrentProgram(
    (programs ?? []).map((row) => ({
      ...row,
      startDate: row.start_date,
      weeksCount: row.weeks_count,
    })),
    today,
  );
  const publication = program?.program_publications;
  if (!program || !publication) return null;
  return readPublication(supabase, organizationId, program, publication, today);
}

// Les séances encadrées de l'organisation, pour retrouver le vrai rendez-vous de chaque séance faite
// avec le coach (coach-meeting.ts).
async function meetingSources(organizationId: string): Promise<MeetingSource[]> {
  return listSessions(organizationId);
}

type ProgramRow = {
  id: string;
  title: string;
  goal: string | null;
  start_date: string;
  weeks_count: number;
  created_by: string | null;
};
type PublicationRow = { id: string; number: number; published_at: string; snapshot_json: unknown };

// Le programme tel que publié (version figée) : semaines, phases, séances v1 et v2.
async function readPublication(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  program: ProgramRow,
  publication: PublicationRow,
  today: string,
): Promise<AthleteProgram> {
  const [{ data: rows, error: sessionsError }, coachSessions] = await Promise.all([
    supabase
      .from("publication_sessions")
      .select("id, source_session_key, week_index, slot_index, session_json")
      .eq("organization_id", organizationId)
      .eq("publication_id", publication.id)
      .order("week_index")
      .order("slot_index"),
    meetingSources(organizationId),
  ]);
  if (sessionsError) throw new Error("Lecture des séances du programme impossible.");
  const coachById = new Map(coachSessions.map((session) => [session.id, session]));

  const snapshot = readPublicationSnapshot(publication.snapshot_json);
  const labels = new Map((snapshot?.weeks ?? []).map((week) => [week.index, week.label ?? null]));
  const lightWeeks = new Set(
    (snapshot?.weeks ?? []).filter((week) => week.light).map((week) => week.index),
  );
  const scheduling = new Map((snapshot?.weeks ?? []).map((week) => [week.index, week.scheduling]));
  const weeks: ProgramWeek[] = Array.from({ length: program.weeks_count }, (_, i) => {
    const monday = addDays(program.start_date, 7 * i);
    return {
      index: i + 1,
      label: labels.get(i + 1) ?? null,
      light: lightWeeks.has(i + 1),
      fixed: scheduling.get(i + 1) === "fixed",
      monday,
      sunday: addDays(monday, 6),
      sessions: [],
    };
  });
  for (const row of rows ?? []) {
    // Une séance illisible est écartée plutôt qu'affichée de travers.
    const session = readStoredSession(row.session_json);
    const week = weeks[row.week_index - 1];
    if (session && week) {
      // Séance avec le coach : le rendez-vous réel de la semaine, lu dans l'agenda depuis l'identifiant
      // et la date figés dans la séance (B3, B4).
      const coachSessionId = session.coachSessionId ?? null;
      const meeting = coachSessionId
        ? findCoachMeeting(coachById.get(coachSessionId), week, session.coachDate ?? null)
        : null;
      const real = meeting?.status === "ok" ? meeting : null;
      week.sessions.push({
        id: row.id,
        key: row.source_session_key,
        weekIndex: row.week_index,
        slotIndex: row.slot_index,
        session,
        headline: blocksHeadline(session),
        day: real ? weekdayOf(real.date) : coachSessionId ? null : (session.fixedDay ?? null),
        time: real ? real.time : coachSessionId ? null : (session.fixedTime ?? null),
        moment: session.moment ?? null,
        coachDate: real?.date ?? null,
        coach:
          coachSessionId && meeting
            ? { sessionId: coachSessionId, status: meeting.status, moved: real?.moved ?? false }
            : null,
      });
    }
  }

  return {
    id: program.id,
    title: program.title,
    goal: program.goal,
    startDate: program.start_date,
    weeksCount: program.weeks_count,
    publicationNumber: publication.number,
    publishedAt: publication.published_at,
    timing: programTiming(
      { startDate: program.start_date, weeksCount: program.weeks_count },
      today,
    ),
    discipline: snapshot?.discipline ?? null,
    sessionsPerWeek: snapshot?.sessionsPerWeek ?? null,
    race: snapshot?.goal?.raceName
      ? {
          name: snapshot.goal.raceName,
          date: snapshot.goal.raceDate ?? null,
          division: snapshot.goal.hyroxDivision ?? null,
        }
      : null,
    createdBy: program.created_by,
    weeks,
  };
}

// Un programme PUBLIÉ précis de l'organisation (PDF de la phase 5), avec le nom de son sportif ; null
// s'il n'existe pas, n'est pas de cette organisation ou n'a jamais été publié (le PDF se tire de la
// version publiée, jamais du brouillon).
export type PublishedProgram = {
  program: AthleteProgram;
  athleteName: string;
  // Ce que le PDF reprend de la publication (tranche 6) : ses fiches, les repères figés du sportif et
  // la catégorie Hyrox ; une version plus ancienne n'a ni réglage de fiches ni repères.
  pdf: {
    fiches: FicheSettings;
    reperes: PublishedReperes | null;
    hyroxDivision: HyroxDivision | null;
  };
};

export async function getPublishedProgram(
  organizationId: string,
  programId: string,
): Promise<PublishedProgram | null> {
  if (!z.uuid().safeParse(programId).success) return null;
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("programs")
    .select(
      "id, title, goal, start_date, weeks_count, created_by, athlete_id, program_publications!programs_active_publication_fkey ( id, number, published_at, snapshot_json )",
    )
    .eq("organization_id", organizationId)
    .eq("id", programId)
    .maybeSingle();
  if (error) throw new Error("Lecture du programme impossible.");
  const publication = row?.program_publications;
  if (!row || !publication) return null;
  // Une version publiée a toujours un sportif (contrainte programs_published_has_athlete).
  const { data: athlete } = row.athlete_id
    ? await supabase
        .from("athlete_profiles")
        .select("display_name")
        .eq("organization_id", organizationId)
        .eq("id", row.athlete_id)
        .maybeSingle()
    : { data: null };
  const program = await readPublication(
    supabase,
    organizationId,
    row,
    publication,
    todayIsoInBrussels(),
  );
  const snapshot = readPublicationSnapshot(publication.snapshot_json);
  return {
    program,
    athleteName: athlete?.display_name ?? "Sportif",
    pdf: {
      fiches: snapshot?.fiches ?? EMPTY_FICHES,
      reperes: snapshot?.reperes ?? null,
      hyroxDivision: snapshot?.goal?.hyroxDivision ?? null,
    },
  };
}

export type ActiveProgram = {
  id: string;
  title: string;
  athleteId: string;
  athleteName: string;
  photoPath: string | null;
  startDate: string;
  weeksCount: number;
};

// Programmes publiés de l'organisation (DÉJÀ vérifiée), pour la carte « Programmes en cours » du
// tableau de bord ; sportifs archivés exclus. Un seul par sportif : celui en cours, sinon le prochain.
export async function listActivePrograms(
  organizationId: string,
  today: string = todayIsoInBrussels(),
): Promise<ActiveProgram[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("programs")
    .select(
      "id, title, start_date, weeks_count, athlete_id, athlete_profiles!inner ( first_name, display_name, photo_path, status )",
    )
    .eq("organization_id", organizationId)
    .eq("status", "published")
    .neq("athlete_profiles.status", "archived")
    // Ordre STABLE (09/11/2026) : à date de début égale, le premier créé d'abord. Sans départage, la
    // base rendait les égalités dans un ordre quelconque, et la carte changeait d'un affichage à
    // l'autre (les programmes de démo commencent tous le même lundi).
    .order("start_date", { ascending: false })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw new Error("Lecture des programmes impossible.");
  // Un programme publié a toujours un sportif (contrainte) : le filtre ne sert qu'au typage.
  const published = (data ?? []).flatMap((row) =>
    row.athlete_id ? [{ ...row, athlete_id: row.athlete_id }] : [],
  );
  const byAthlete = new Map<string, typeof published>();
  for (const row of published)
    byAthlete.set(row.athlete_id, [...(byAthlete.get(row.athlete_id) ?? []), row]);
  const shown = new Set(
    [...byAthlete.values()].flatMap((rows) => {
      const picked = pickCurrentProgram(
        rows.map((row) => ({ id: row.id, startDate: row.start_date, weeksCount: row.weeks_count })),
        today,
      );
      return picked ? [picked.id] : [];
    }),
  );
  const rows = published
    .filter((row) => shown.has(row.id))
    .map((row) => ({
      id: row.id,
      title: row.title,
      athleteId: row.athlete_id,
      // display_name est calculé par la base : jamais vide, le repli ne sert qu'au typage.
      athleteName: row.athlete_profiles.display_name ?? row.athlete_profiles.first_name,
      photoPath: row.athlete_profiles.photo_path,
      startDate: row.start_date,
      weeksCount: row.weeks_count,
    }));
  // En cours d'abord, puis à venir (recette du 11/11/2026).
  return orderForDashboard(rows, today);
}

// Semaine en cours d'un programme (1 à n), bornée : avant le début, 1 ; après la fin, n.
export function currentWeekIndex(startDate: string, weeksCount: number, today: string): number {
  const days = Math.floor((Date.parse(today) - Date.parse(startDate)) / 86_400_000);
  return Math.min(Math.max(Math.floor(days / 7) + 1, 1), weeksCount);
}

// ---------------------------------------------------------------------------
// Page Programmes, onglet Programmes (01) : tous les programmes de l'organisation (DÉJÀ vérifiée).
// ---------------------------------------------------------------------------
export const PROGRAM_WITHOUT_ATHLETE = "Sans sportif";

export type ProgramListItem = {
  id: string;
  title: string;
  discipline: "running" | "strength" | "hyrox" | "hybrid" | null;
  // null : programme sans sportif (tranche 5), « Sans sportif » sur sa carte.
  athleteId: string | null;
  athleteName: string;
  photoPath: string | null;
  startDate: string;
  weeksCount: number;
  status: ProgramListStatus;
  publicationNumber: number | null;
  // Le brouillon est plus récent que la version publiée.
  hasUnpublishedChanges: boolean;
  // Semaine en cours (1 à N) d'un programme en cours.
  currentWeek: number | null;
  // Séances de la version publiée, sinon celles du brouillon (revue MVP du 13/11, C16 : un brouillon
  // parti de zéro n'a encore aucune séance, il n'en annonçait pas moins « 48 séances »).
  sessionsTotal: number | null;
  // « HYROX Gand · 13 déc. » (objectif de course du brouillon), ou l'objectif écrit d'avant l'éditeur.
  goalLine: string | null;
  updatedAt: string;
};

const raceGoalSchema = z.object({
  raceName: z.string().optional(),
  raceDate: z.string().optional(),
});
// Les semaines d'un brouillon, juste assez pour compter ses séances.
const draftWeeksSchema = z.array(z.object({ sessions: z.array(z.unknown()) }));

export type ProgramListFilters = {
  status?: ProgramListStatus | "all";
  // « Tous » sans filtre de statut : avec les archivés aussi (onglet « Archivés », phase 4).
  includeArchived?: boolean;
  discipline?: "running" | "strength" | "hyrox" | "hybrid";
  athleteId?: string;
  search?: string;
};

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export async function listPrograms(
  organizationId: string,
  filters: ProgramListFilters = {},
  today: string = todayIsoInBrussels(),
): Promise<ProgramListItem[]> {
  const supabase = await createClient();
  let query = supabase
    .from("programs")
    .select(
      "id, title, goal, discipline, athlete_id, start_date, weeks_count, status, updated_at, athlete_profiles ( first_name, display_name, photo_path, program_type ), program_drafts ( revision, draftWeeks:draft_json->weeks, raceGoal:draft_json->goal ), program_publications!programs_active_publication_fkey ( number, source_revision, publication_sessions ( count ) )",
    )
    .eq("organization_id", organizationId)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: true });
  if (filters.athleteId && z.uuid().safeParse(filters.athleteId).success) {
    query = query.eq("athlete_id", filters.athleteId);
  }
  if (filters.discipline) query = query.eq("discipline", filters.discipline);
  const { data, error } = await query;
  if (error) throw new Error("Lecture des programmes impossible.");

  const search = filters.search ? normalize(filters.search.trim()) : "";
  return (data ?? [])
    .map((row) => {
      const status = programListStatus(
        {
          status: row.status as "draft" | "published" | "archived",
          startDate: row.start_date,
          weeksCount: row.weeks_count,
        },
        today,
      );
      const publication = row.program_publications;
      const draft = Array.isArray(row.program_drafts)
        ? (row.program_drafts[0] ?? null)
        : row.program_drafts;
      // Jointure à gauche (tranche 5) : un programme sans sportif garde sa carte, « Sans sportif ».
      const profile = row.athlete_profiles;
      const athleteName = profile
        ? (profile.display_name ?? profile.first_name)
        : PROGRAM_WITHOUT_ATHLETE;
      // Séances : celles de la version publiée ; pour un brouillon, celles qu'il contient vraiment.
      const published = publication?.publication_sessions?.[0]?.count;
      const drafted = draftWeeksSchema.safeParse(draft?.draftWeeks).data;
      const inDraft = drafted
        ? drafted.reduce((total, week) => total + week.sessions.length, 0)
        : null;
      const race = raceGoalSchema.safeParse(draft?.raceGoal).data;
      return {
        id: row.id,
        title: row.title,
        // Programme publié avant l'éditeur : pas de discipline enregistrée, celle du sportif.
        // « other » (page blanche pas encore écrite) : pas de discipline affichée.
        discipline: (row.discipline === "other"
          ? null
          : (row.discipline ?? profile?.program_type ?? null)) as ProgramListItem["discipline"],
        athleteId: row.athlete_id,
        athleteName,
        photoPath: profile?.photo_path ?? null,
        startDate: row.start_date,
        weeksCount: row.weeks_count,
        status,
        publicationNumber: publication?.number ?? null,
        hasUnpublishedChanges:
          publication !== null && draft !== null && publication.source_revision !== draft.revision,
        currentWeek:
          status === "current" ? currentWeekIndex(row.start_date, row.weeks_count, today) : null,
        sessionsTotal: typeof published === "number" && published > 0 ? published : inDraft,
        goalLine: race?.raceName
          ? [race.raceName, race.raceDate ? formatDayMonth(race.raceDate) : null]
              .filter(Boolean)
              .join(" · ")
          : row.goal,
        updatedAt: row.updated_at,
      };
    })
    .filter((item) =>
      filters.status && filters.status !== "all"
        ? item.status === filters.status
        : filters.includeArchived || item.status !== "archived",
    )
    .filter((item) =>
      search
        ? normalize(item.title).includes(search) || normalize(item.athleteName).includes(search)
        : true,
    );
}

export type AthleteProgramRow = {
  id: string;
  title: string;
  status: "draft" | "published" | "archived";
  startDate: string;
  weeksCount: number;
  // Brouillon, en cours, à venir, terminé ou archivé (les pastilles de la page Programmes).
  listStatus: ProgramListStatus;
};

// Programmes d'un sportif (organisation DÉJÀ vérifiée), du plus récent au plus ancien, archivés
// compris (phase 4 : un ancien programme archivé reste un programme à copier) : l'onglet Programme y
// cherche un brouillon jamais publié, un programme à copier, et liste ses autres programmes (B7).
export async function listAthleteProgramRows(
  organizationId: string,
  athleteId: string,
  today: string = todayIsoInBrussels(),
): Promise<AthleteProgramRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("programs")
    .select("id, title, status, start_date, weeks_count, updated_at")
    .eq("organization_id", organizationId)
    .eq("athlete_id", athleteId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error("Lecture des programmes du sportif impossible.");
  return programRows(data ?? [], today);
}

// Programmes SANS sportif (tranche 5 : brouillons créés depuis « Créer un programme » sans choisir pour
// qui), même forme : l'Assistant IA les liste (voir_programmes sans sportif_id, tranche 7).
export async function listUnassignedProgramRows(
  organizationId: string,
  today: string = todayIsoInBrussels(),
): Promise<AthleteProgramRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("programs")
    .select("id, title, status, start_date, weeks_count, updated_at")
    .eq("organization_id", organizationId)
    .is("athlete_id", null)
    .order("updated_at", { ascending: false });
  if (error) throw new Error("Lecture des programmes sans sportif impossible.");
  return programRows(data ?? [], today);
}

function programRows(
  data: { id: string; title: string; status: string; start_date: string; weeks_count: number }[],
  today: string,
): AthleteProgramRow[] {
  return data.map((row) => {
    const status =
      row.status === "draft" ? "draft" : row.status === "archived" ? "archived" : "published";
    return {
      id: row.id,
      title: row.title,
      status,
      startDate: row.start_date,
      weeksCount: row.weeks_count,
      listStatus: programListStatus(
        { status, startDate: row.start_date, weeksCount: row.weeks_count },
        today,
      ),
    };
  });
}

// Programmes publiés dont la version active a une séance faite avec cette séance encadrée (revue MVP
// du 13/11, B4) : la page d'une séance de l'agenda prévient avant de la supprimer.
export async function listProgramsLinkedToCoachSession(
  organizationId: string,
  coachSessionId: string,
): Promise<{ id: string; title: string; athleteName: string }[]> {
  if (!z.uuid().safeParse(coachSessionId).success) return [];
  const supabase = await createClient();
  const { data: linked, error } = await supabase
    .from("publication_sessions")
    .select("publication_id")
    .eq("organization_id", organizationId)
    .or(
      `session_json->withCoach->>coachSessionId.eq.${coachSessionId},session_json->withCoach->>sessionId.eq.${coachSessionId}`,
    );
  if (error) throw new Error("Lecture des programmes liés impossible.");
  const publicationIds = [...new Set((linked ?? []).map((row) => row.publication_id))];
  if (publicationIds.length === 0) return [];
  const { data: programs, error: programsError } = await supabase
    .from("programs")
    .select("id, title, athlete_profiles ( first_name, display_name )")
    .eq("organization_id", organizationId)
    .eq("status", "published")
    .in("active_publication_id", publicationIds);
  if (programsError) throw new Error("Lecture des programmes liés impossible.");
  return (programs ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    athleteName: row.athlete_profiles?.display_name ?? row.athlete_profiles?.first_name ?? "",
  }));
}
