import { blockCards, type CardOptions, type SessionCard } from "../blocks/cards";
import { estimateBlocks } from "../blocks/estimate";
import { sportLabels, type Block, type SessionContentV3 } from "../blocks/schema";
import { formatDuration, formatTotalDistance, sessionDistance } from "../blocks/text";
import { sessionMomentLabels, type SessionMoment, type Weekday } from "../session-v2";

// Une séance dans le livre du PDF (tranche 6, maquette v18) : une petite étiquette de couleur
// (« MATIN · RUNNING »), le titre en grand et, à côté, « ≈ 67 min · 10,6 km » ; puis les cartes de
// l'app (blockCards : une carte par étape, un cadre par groupe), avec la distance d'un « Répéter ».

export type BookSessionInput = {
  key: string;
  title: string;
  content: SessionContentV3;
  // La durée enregistrée de la séance (elle garde la correction du coach, comme l'app).
  durationMinutes: number;
  // Jour fixé, ou celui du rendez-vous du coach ; null « dans l'ordre ».
  day: Weekday | null;
  moment: SessionMoment | null;
  time: string | null;
  // Date réelle d'une séance avec le coach.
  date: string | null;
};

// Running bleu, musculation rouge, Hyrox jaune ; les autres sports en gris.
export type BookTone = "running" | "strength" | "hyrox" | "other";

export type BookSessionView = {
  key: string;
  tag: string;
  tone: BookTone;
  title: string;
  total: string;
  cards: SessionCard[];
};

export type BookSessionOptions = CardOptions & {
  vmaKmh?: number;
  // Le moment s'écrit quand le jour a plusieurs séances (maquette : momentOf).
  showMoment?: boolean;
};

export function sportName(content: SessionContentV3): string {
  return content.sport === "other"
    ? (content.sportName ?? sportLabels.other)
    : sportLabels[content.sport];
}

export function bookTone(content: SessionContentV3): BookTone {
  const sport = content.sport;
  return sport === "running" || sport === "strength" || sport === "hyrox" ? sport : "other";
}

// « ≈ 67 min · 10,6 km » : toujours en minutes, la distance à partir de 300 m.
export function sessionTotal(
  session: Pick<BookSessionInput, "content" | "durationMinutes">,
): string {
  const seconds =
    session.durationMinutes > 0
      ? session.durationMinutes * 60
      : estimateBlocks(session.content).seconds;
  if (seconds <= 0) return "";
  const meters = sessionDistance(session.content);
  return [
    `≈ ${formatDuration(Math.max(60, Math.round(seconds / 60) * 60))}`,
    ...(meters >= 300 ? [formatTotalDistance(meters)] : []),
  ].join(" · ");
}

// Sous « Répéter ×8 » : la course qu'il représente, « ≈ 3,2 km en tout » (à partir de 300 m).
function withRepeatTotals(
  cards: SessionCard[],
  items: Block[],
  content: SessionContentV3,
  vmaKmh: number | undefined,
): SessionCard[] {
  return cards.map((card, i) => {
    const block = items[i];
    if (card.kind !== "group" || block?.t !== "group") return card;
    const inner = withRepeatTotals(card.cards, block.items, content, vmaKmh);
    if (block.format !== "repeat") return { ...card, cards: inner };
    const meters = estimateBlocks(
      { ...content, items: [block] },
      vmaKmh !== undefined ? { vmaKmh } : {},
    ).runMeters;
    const total = meters >= 300 ? `≈ ${formatTotalDistance(meters)} en tout` : "";
    const sub = [card.sub, total].filter(Boolean).join(" · ");
    return { ...card, cards: inner, ...(sub ? { sub } : {}) };
  });
}

export function bookSession(
  session: BookSessionInput,
  options: BookSessionOptions,
): BookSessionView {
  const { content } = session;
  const moment = options.showMoment && session.moment ? sessionMomentLabels[session.moment] : null;
  const tag = [moment, sportName(content), session.time]
    .filter(Boolean)
    .join(" · ")
    .toLocaleUpperCase("fr-FR");
  const cards = blockCards(content, options.maxes ? { maxes: options.maxes } : {});
  return {
    key: session.key,
    tag,
    tone: bookTone(content),
    title: session.title,
    total: sessionTotal(session),
    cards: withRepeatTotals(cards, content.items, content, options.vmaKmh),
  };
}
