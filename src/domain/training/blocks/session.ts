import type { Discipline } from "../discipline";
import type { ProgramPlan } from "../program-plan";
import type { HyroxDivision } from "../session-ids";
import type { AnySessionContent, SessionBody } from "../session-v2";
import { reid } from "./edit";
import { blocksOfSession } from "./from-v2";
import {
  SPORTS,
  disciplineOfSport,
  sportLabels,
  type Block,
  type SessionContentV3,
  type Sport,
} from "./schema";

// Une séance du brouillon au format en blocs (tranche 2) : la v2 y vit encore, jusqu'à sa première
// modification dans l'éditeur en blocs.

export function isBlocksContent(content: AnySessionContent): content is SessionContentV3 {
  return "format" in content && content.format === "blocks";
}

// La discipline d'une séance, pour sa couleur, son libellé et la colonne `discipline` des modèles.
export function sessionDiscipline(content: AnySessionContent): Discipline {
  return isBlocksContent(content) ? disciplineOfSport(content.sport) : content.discipline;
}

// Ce que la colonne `discipline` d'un modèle de séance retient : le sport d'une séance en blocs
// (« cycling », pas la couleur « hybrid »), la discipline d'une séance v2.
export function templateSport(content: AnySessionContent): Sport | Discipline {
  return isBlocksContent(content) ? content.sport : content.discipline;
}

// La séance au format en blocs, sans rien perdre : l'objectif et le conseil deviennent les blocs texte
// « Objectif » (au début) et « Conseil » (à la fin) et quittent l'enveloppe ; tout le reste est gardé.
// Une séance déjà en blocs est rendue telle quelle (même référence).
export function toBlocksSession<T extends SessionBody>(session: T): T {
  if (isBlocksContent(session.content)) return session;
  const { objective: _objective, coachTip: _coachTip, ...rest } = session;
  return { ...rest, content: blocksOfSession(session) } as T;
}

// Un modèle de séance copié dans une séance (bibliothèque, onglet « Modèles ») : ses blocs (un
// modèle v2 est converti), avec de nouveaux identifiants à chaque copie. `into` : le sport de la
// séance qui reçoit les blocs ; s'il diffère, chaque étape sans sport prend celui du modèle (une étape
// sans sport suit la séance : « Sortie longue » ajoutée à une séance de musculation resterait sinon
// « Musculation 12 km », relecture finale de la tranche 3). Un sport écrit à la main garde son nom.
export function templateBlocks(
  body: SessionBody,
  into?: { sport: Sport; sportName?: string },
): SessionContentV3 {
  const content = isBlocksContent(body.content) ? body.content : blocksOfSession(body);
  const items = content.items.map(reid);
  const same = !into || (into.sport === content.sport && into.sportName === content.sportName);
  if (same) return { ...content, items };
  const pin = (list: Block[]): Block[] =>
    list.map((block) => {
      if (block.t === "group") return { ...block, items: pin(block.items) };
      if (block.t !== "step" || block.sport) return block;
      return content.sport === "other"
        ? { ...block, sport: "other", name: block.name ?? content.sportName ?? "Autre sport" }
        : { ...block, sport: content.sport };
    });
  return { ...content, items: pin(items) };
}

// Une séance VIDE qui prend un modèle de séance : son titre (déjà coupé à la longueur permise), son
// type, ses blocs et son origine. L'objectif et le conseil d'un modèle v2 sont déjà des blocs texte
// (templateBlocks) : jamais aussi dans l'enveloppe, que l'éditeur ne montre pas et que le PDF
// imprimerait une seconde fois (relecture finale de la tranche 7).
export function sessionFromTemplate<S extends SessionBody>(
  session: S,
  template: { id: string; version: number; body: SessionBody },
  title: string,
): S {
  return {
    ...session,
    title,
    sessionType: template.body.sessionType,
    content: templateBlocks(template.body),
    sourceTemplate: { id: template.id, version: template.version },
  };
}

// --- En-tête de la séance (tranche 2) -----------------------------------------
const SPORT_NAME_MAX = 40;
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

// La discipline d'une séance : un sport de la liste (sans nom), ou un sport écrit à la main (avec
// son nom). Les blocs restent ; les étapes sans sport à elles suivent celui de la séance. La
// catégorie Hyrox fixée reste aussi (elle ne compte que pour une séance Hyrox).
export function withSport(
  content: SessionContentV3,
  sport: Sport,
  sportName?: string,
): SessionContentV3 {
  const next: SessionContentV3 = { ...content, sport };
  if (sport === "other" && sportName) next.sportName = sportName;
  else delete next.sportName;
  return next;
}

// Ce que le coach a choisi ou écrit dans la fiche « Discipline de la séance » : un sport de la liste
// (« vélo » ou « cycling » → Vélo), « other:Padel » (un sport déjà écrit), ou un nouveau nom (avec une
// majuscule, 40 caractères au plus). Vide : null.
export function sportChoice(raw: string): { sport: Sport; sportName?: string } | null {
  const written = raw.startsWith("other:");
  const name = (written ? raw.slice("other:".length) : raw).trim().replace(/\s+/g, " ");
  if (!name) return null;
  if (!written) {
    const key = plain(name);
    const known = SPORTS.find(
      (sport) => sport !== "other" && (sport === key || plain(sportLabels[sport]) === key),
    );
    if (known) return { sport: known };
  }
  const short = name.slice(0, SPORT_NAME_MAX);
  return { sport: "other", sportName: short.charAt(0).toLocaleUpperCase("fr") + short.slice(1) };
}

// Le champ « Charges » d'une séance Hyrox : une catégorie fixée, ou null pour celle du sportif.
export function withDivision(
  content: SessionContentV3,
  division: HyroxDivision | null,
): SessionContentV3 {
  const next: SessionContentV3 = { ...content };
  if (division) next.hyroxDivision = division;
  else delete next.hyroxDivision;
  return next;
}

// ---------------------------------------------------------------------------
// L'éditeur d'un modèle de séance (tranche 5) : le modèle s'ouvre comme un plan d'une semaine et d'une
// seule séance (clé « modele »), pour réutiliser l'éditeur de séance en blocs ; il s'enregistre en
// reprenant cette séance. Le titre du modèle est celui de la séance. Un modèle v2 s'ouvre en blocs.
// ---------------------------------------------------------------------------

export const TEMPLATE_SESSION_KEY = "modele";

export function templatePlan(title: string, body: SessionBody): ProgramPlan {
  const session = toBlocksSession({ ...body, title });
  return {
    schemaVersion: 2,
    title,
    discipline: sessionDiscipline(session.content),
    aimDefaults: { running: "pace", strength: "kg" },
    sessionsPerWeek: 1,
    phases: [],
    weeks: [
      {
        index: 1,
        light: false,
        scheduling: "ordered",
        sessions: [{ ...session, key: TEMPLATE_SESSION_KEY, athleteCanMove: false }],
      },
    ],
  };
}

// La séance du plan, sans ce qui n'appartient qu'à une séance de programme (clé, jour, moment,
// rendez-vous, modèle d'origine, durée « écrite à la main »).
export function templateBody(plan: ProgramPlan): SessionBody {
  const session = plan.weeks[0]?.sessions.find((item) => item.key === TEMPLATE_SESSION_KEY);
  if (!session) throw new Error("Le modèle n'a pas de séance.");
  const { title, sessionType, durationMinutes, objective, coachTip, content } = session;
  return {
    title,
    sessionType,
    durationMinutes,
    ...(objective !== undefined ? { objective } : {}),
    ...(coachTip !== undefined ? { coachTip } : {}),
    content,
  };
}
