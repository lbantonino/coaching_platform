import { blockCards, type SessionCard } from "./blocks/cards";
import type { FicheSource } from "./pdf/book-fiches";

// La fiche « Abréviations » du PDF (lot 1, tâche 8, demande d'Antonino du 10/12) : les abréviations
// et les mots techniques que le programme écrit vraiment, chacun expliqué en une phrase simple pour
// un débutant. L'ordre de la table est celui de la fiche : la course, le vélo, l'effort, la
// musculation, puis les formats. Fonctions pures, testées par Vitest.

export type GlossaryEntry = { term: string; meaning: string; pattern: RegExp };

// Un mot entier : ni lettre (accents compris) ni chiffre juste avant ou juste après. Le \b de
// JavaScript prend « è » pour une coupure : « Emomètre » contiendrait « EMOM ».
const word = (source: string, flags = "i") =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, `u${flags}`);
// Une unité après un nombre ou un mot (« 4:10 /km », « 5:30 min/km ») : seulement pas de lettre après.
const unit = (source: string) => new RegExp(`(?:${source})(?![\\p{L}\\p{N}])`, "u");

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "/km",
    // Espace insécable dans « 5:30 /km » : jamais coupé en fin de ligne.
    meaning:
      "Allure : le temps pour courir 1 km. 5:30\u00a0/km veut dire 5 min 30 s par kilomètre.",
    pattern: unit("\\/\\s?km"),
  },
  {
    term: "/500 m",
    meaning: "Allure au rameur ou au SkiErg : le temps pour faire 500 m.",
    pattern: unit("\\/\\s?500\\s?m"),
  },
  {
    term: "/100 m",
    meaning: "Allure en natation : le temps pour nager 100 m.",
    pattern: unit("\\/\\s?100\\s?m"),
  },
  {
    term: "VMA",
    meaning:
      "Vitesse maximale aérobie : la vitesse de course la plus haute que tu tiens environ 6 minutes.",
    pattern: word("VMA"),
  },
  {
    term: "Seuil",
    meaning: "Une allure dure mais régulière, que tu pourrais tenir environ une heure.",
    pattern: word("seuils?"),
  },
  {
    term: "Z1 à Z5",
    meaning: "Zones d'effort, de Z1 (très facile, tu parles sans peine) à Z5 (effort maximal).",
    pattern: word("Z[1-5]|zones?\\s?[1-5]"),
  },
  {
    term: "FC",
    meaning:
      "Fréquence cardiaque : les battements de ton cœur par minute. FC max : la plus haute que tu atteins.",
    pattern: word("FC", ""),
  },
  {
    term: "bpm",
    meaning: "Battements par minute, l'unité de la fréquence cardiaque.",
    pattern: word("bpm"),
  },
  {
    term: "FTP",
    meaning: "La puissance que tu tiens environ une heure à vélo, en watts.",
    pattern: word("FTP"),
  },
  {
    term: "W",
    meaning: "Watts : la puissance que tu produis sur le vélo ou le rameur.",
    pattern: unit("\\d\\s?W"),
  },
  {
    term: "RPE",
    meaning: "Effort ressenti, noté de 1 (très facile) à 10 (impossible d'en faire plus).",
    pattern: word("RPE"),
  },
  {
    term: "RIR",
    meaning: "Répétitions en réserve : combien tu pourrais encore en faire à la fin de la série.",
    pattern: word("RIR"),
  },
  {
    term: "% max",
    meaning: "Un pourcentage de ta charge maximale, la plus lourde que tu soulèves une seule fois.",
    // « 70 % max », « 70 % du max » ; jamais « % FC max » (la fréquence cardiaque).
    pattern: unit("%\\s?(?:du\\s)?max"),
  },
  {
    term: "1RM",
    meaning: "La charge la plus lourde que tu soulèves une seule fois.",
    pattern: word("1\\s?RM"),
  },
  {
    term: "Tempo",
    meaning:
      "La vitesse du mouvement, en secondes : descente, pause en bas, montée, pause en haut.",
    // « Tempo 3-1-1-0 », « tempo 3110 » : 3 ou 4 chiffres (ou X), comme la saisie de l'éditeur ; jamais
    // l'« allure tempo » de la course (« Tempo 20 min », « tempo 3 × 10 min », « Tempo 100 m »).
    pattern: new RegExp(
      "(?<![\\p{L}\\p{N}])tempo\\s?\\d[-\\s]?[\\dx][-\\s]?[\\dx](?:[-\\s]?[\\dx])?(?![\\p{L}\\p{N}])(?!\\s?(?:m|km|min|s|sec)(?![\\p{L}]))",
      "iu",
    ),
  },
  {
    term: "SDT",
    meaning: "Soulevé de terre : tu soulèves une barre posée au sol jusqu'à être debout.",
    pattern: word("SDT"),
  },
  {
    term: "BBJ",
    meaning: "Burpee broad jump : un burpee suivi d'un saut en longueur pieds joints.",
    pattern: word("BBJ"),
  },
  {
    term: "KB",
    meaning: "Kettlebell : une boule en fonte avec une poignée.",
    pattern: word("KB", ""),
  },
  {
    term: "DB",
    meaning: "Haltère court, tenu dans une main (de l'anglais « dumbbell »).",
    pattern: word("DB", ""),
  },
  {
    term: "Superset",
    meaning: "Deux exercices enchaînés sans repos ; le repos vient après le second.",
    pattern: word("supersets?"),
  },
  {
    term: "Triset",
    meaning: "Trois exercices enchaînés sans repos ; le repos vient après le troisième.",
    pattern: word("trisets?"),
  },
  {
    term: "EMOM",
    meaning:
      "Every minute on the minute : chaque minute, tu fais le travail demandé, puis tu récupères jusqu'à la minute suivante.",
    pattern: word("EMOM"),
  },
  {
    term: "AMRAP",
    meaning: "As many rounds as possible : le plus de tours possible dans le temps donné.",
    pattern: word("AMRAP"),
  },
  {
    term: "For time",
    meaning: "Tout le travail, le plus vite possible : ton temps est le résultat.",
    pattern: word("for\\s+time"),
  },
];

// Les mots de la table présents dans ces textes, dans l'ordre de la table, chacun une fois.
export function glossaryFor(texts: string[]): { term: string; meaning: string }[] {
  const all = texts.join("\n");
  return GLOSSARY.filter((entry) => entry.pattern.test(all)).map(({ term, meaning }) => ({
    term,
    meaning,
  }));
}

function cardTexts(cards: SessionCard[]): string[] {
  return cards.flatMap((card) =>
    card.kind === "card"
      ? [card.title, card.aside ?? "", ...card.lines, ...card.sub]
      : [card.title, card.aside ?? "", card.sub ?? "", card.footer ?? "", ...cardTexts(card.cards)],
  );
}

// Ce que le PDF écrit pour chaque séance : son titre et le texte de ses cartes (bookSession).
export function programTexts(weeks: FicheSource["weeks"]): string[] {
  return weeks
    .flatMap((week) =>
      week.sessions.flatMap((session) => [
        session.title,
        ...cardTexts(blockCards(session.content)),
      ]),
    )
    .filter((text) => text !== "");
}
