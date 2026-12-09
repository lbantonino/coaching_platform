import { HYROX_STATION_RULES } from "../hyrox-official";
import { HYROX_STATIONS, type HyroxStation } from "../session-ids";
import { newBlockId } from "./edit";
import {
  blockSchema,
  sportLabels,
  type Block,
  type BlockSet,
  type Exercise,
  type Group,
  type GroupFormat,
  type Sport,
  type Step,
  type Target,
  type TextBlock3,
} from "./schema";

// La barre d'écriture (tranche 3) : une phrase écrite vite (« 6x1000 r2' @4:10 », « squat 4x8 60 kg
// r2' », « superset 3 tours: pompes 12 + tractions 8 », « vélo 1h Z2 ») devient des blocs. Sans IA :
// les règles de la maquette v18 (core.js : parseLine, parseStep, parseOne… ; ui.js : parseText,
// naturalize), reprises telles quelles. La lecture produit d'abord les blocs de la maquette, puis les
// traduit en blocs v3. Ce qui n'est pas compris, ou qui sort des bornes du format, reste en texte,
// tel quel : jamais une étape devinée.

// --- Contexte ---------------------------------------------------------------------------------------
export type LearnedWord = { key: string; kind: "sport" | "exercise"; name: string };
export type ParseContext = {
  sport: Sport;
  sportName?: string;
  // Les ajouts vont dans ce groupe : dans un superset ou un circuit, un exercice n'a qu'une série.
  inGroup?: GroupFormat | null;
  // « Coory le retient » : les mots appris par l'organisation.
  learned?: LearnedWord[];
  // Les exercices de la Bibliothèque : un nom reconnu prend son identifiant.
  library?: { id: string; name: string }[];
};
// « « Padel », c'est un sport ou un exercice ? »
export type Question = { key: string; name: string };

// --- Texte simple -----------------------------------------------------------------------------------
const plain = (value: string) =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`´′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[×*]/g, "x")
    .replace(/\s+/g, " ")
    .trim();
const cap = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

// La clé d'un mot appris : minuscule, sans accents, espaces simples.
export const wordKey = (name: string) => plain(name);

// --- Durées, distances --------------------------------------------------------------------------------
const DUR_BASE = String.raw`\d+\s*h\s*\d{0,2}(?![a-z0-9])|\d+\s*(?:min|mn)\s*\d{1,2}\s*(?:sec\b|s\b|")|\d+\s*(?:min|mn)\s*\d{2}(?![\d:%'"]|\s*(?:x|kg|km|m\b|min|mn|s\b|sec|reps?\b))|\d+'\d{2}"?|\d+\s*(?:minutes?\b|min\b|mn\b|')|\d+\s*(?:secondes?\b|sec\b|s\b|")`;
const DUR_SRC = DUR_BASE + String.raw`|\d{1,2}:\d{2}(?!\d)`;

function durToSec(value: string): number | null {
  const t = String(value).replace(/\s+/g, "");
  let m: RegExpExecArray | null;
  if ((m = /^(\d+)h(\d{1,2})?$/.exec(t))) return +m[1]! * 3600 + (m[2] ? +m[2] * 60 : 0);
  if ((m = /^(\d+)(?:minutes?|min|mn|')(\d{1,2})?(?:secondes?|sec|s|")?$/.exec(t))) {
    return +m[1]! * 60 + (m[2] ? +m[2] : 0);
  }
  if ((m = /^(\d+)(?:secondes?|sec|s|")$/.exec(t))) return +m[1]!;
  if ((m = /^(\d{1,2}):(\d{2})$/.exec(t))) return +m[1]! * 60 + +m[2]!;
  return null;
}

function distOf(value: string): number | null {
  const m = /^(\d+(?:[.,]\d+)?)\s*(km|m)$/.exec(String(value).trim());
  if (!m) return null;
  const v = parseFloat(m[1]!.replace(",", "."));
  return m[2] === "km" ? v * 1000 : v;
}

// --- Les blocs de la maquette ---------------------------------------------------------------------------
type Kind = "run" | "rest" | "sport" | "station" | "ex";
type MMeasure =
  | { type: "time"; v: number }
  | { type: "dist"; v: number }
  | { type: "reps"; v: number }
  | { type: "count"; v: number }
  | { type: "open" };
type MTarget =
  | { type: "pace"; from: number; to: number; raw: string | null }
  | { type: "speed"; kmh: number }
  | { type: "per"; sec: number; per: 100 | 500 }
  | { type: "bpm"; from: number; to: number }
  | { type: "zone"; zone: number }
  | { type: "pct"; from: number; to: number; unit: "vma" | "ftp" | "fcmax" | "max" | "free" }
  | { type: "watts"; w: number }
  | { type: "rpe"; value: number }
  | { type: "rir"; value: number }
  | { type: "named"; label: string }
  | { type: "sendoff"; sec: number }
  | { type: "kg"; kg: number; double: number | null }
  | { type: "bw" }
  | { type: "official" };
type MStep = {
  t: "step";
  kind: Kind;
  role: "warmup" | "cooldown" | "run" | null;
  name: string;
  measure: MMeasure | null;
  sets: number | null;
  target: MTarget | null;
  note: string | null;
  ask: boolean;
  // Exercice.
  reps?: string | null;
  repsList?: number[] | null;
  hold?: number | null;
  dist?: number | null;
  rest?: number | null;
  tempo?: string | null;
};
type MGroup = {
  t: "group";
  format: GroupFormat;
  times: number;
  dur: number | null;
  rest: number | null;
  title: string | null;
  items: MBlock[];
};
type MNote = { t: "note"; text: string; flagged: boolean };
type MBlock = MStep | MGroup | MNote;

type Entry = { kind: Kind; name: string; role?: "warmup" | "cooldown" | "run"; erg?: boolean };
type Ctx = {
  discipline: "running" | "strength" | "hyrox" | "other";
  // Le sport d'une séance « autre » (« Vélo », « Natation », « Padel ») ; null en course, muscu, Hyrox.
  sport: string | null;
  inGroup: GroupFormat | null;
  orig: Map<string, string>;
  learned: Map<string, Entry>;
};

const mkStep = (kind: Kind, o: Partial<MStep> = {}): MStep => ({
  t: "step",
  kind,
  role: null,
  name: "",
  measure: null,
  sets: null,
  target: null,
  note: null,
  ask: false,
  ...o,
});
const mkGroup = (format: GroupFormat, o: Partial<MGroup> = {}): MGroup => ({
  t: "group",
  format,
  times: 1,
  dur: null,
  rest: null,
  title: null,
  items: [],
  ...o,
});
const mkNote = (text: string, flagged = false): MNote => ({ t: "note", text, flagged });

// --- Mots connus ---------------------------------------------------------------------------------------
const NAMES = new Map<string, Entry>();
const def = (aliases: string, entry: Entry) =>
  aliases.split("|").forEach((alias) => NAMES.set(alias, entry));
def("echauffement|echauff|echauf|warm up|warmup|wu", {
  kind: "run",
  role: "warmup",
  name: "Échauffement",
});
def("retour au calme|retour calme|rac|cool down|cooldown|decrassage", {
  kind: "run",
  role: "cooldown",
  name: "Retour au calme",
});
def("course|run|running|courir|cap|course a pied", { kind: "run", role: "run", name: "Course" });
def("footing|jogging|jog|endurance|ef|endurance fondamentale", {
  kind: "run",
  role: "run",
  name: "Footing",
});
def("sortie longue|sl", { kind: "run", role: "run", name: "Sortie longue" });
def("trail", { kind: "run", role: "run", name: "Trail" });
def("cotes|cote", { kind: "run", role: "run", name: "Côtes" });
def("lignes droites|ligne droite|educatifs|gammes", {
  kind: "run",
  role: "run",
  name: "Lignes droites",
});
def("skierg|ski erg|ski", { kind: "station", name: "SkiErg", erg: true });
def("sled push|push", { kind: "station", name: "Sled Push" });
def("sled pull|pull", { kind: "station", name: "Sled Pull" });
def("burpee broad jumps|burpee broad jump|burpees broad jumps|burpees broad jump|bbj", {
  kind: "station",
  name: "Burpee Broad Jumps",
});
def("rameur|rowing|row|rowerg", { kind: "station", name: "Rameur", erg: true });
def("farmers carry|farmer carry|farmers walk|farmer walk|farmers|farmer", {
  kind: "station",
  name: "Farmers Carry",
});
def("sandbag lunges|sandbag lunge|fentes sandbag|sandbag", {
  kind: "station",
  name: "Sandbag Lunges",
});
def("wall balls|wall ball|wallballs|wallball", { kind: "station", name: "Wall Balls" });
def("velo|bike|cyclisme|home trainer|ht|vtt|gravel", { kind: "sport", name: "Vélo" });
def("natation|nage|swim|crawl|piscine", { kind: "sport", name: "Natation" });
def("marche inclinee|tapis incline|marche en pente", { kind: "sport", name: "Marche inclinée" });
def("marche|marche rapide|rando|randonnee", { kind: "sport", name: "Marche" });
def("corde a sauter|corde|jump rope", { kind: "sport", name: "Corde à sauter" });
def("assault bike|air bike|airbike|bikeerg|bike erg|echo bike", {
  kind: "sport",
  name: "Assault bike",
});
def("elliptique", { kind: "sport", name: "Elliptique" });
def("yoga", { kind: "sport", name: "Yoga" });
def("mobilite", { kind: "sport", name: "Mobilité" });
def("etirements|stretching", { kind: "sport", name: "Étirements" });
// Exercices courants : reconnus d'office, avec leur nom habituel.
(
  [
    ["squat|back squat|squats", "Squat"],
    ["front squat", "Front squat"],
    ["goblet squat|squat goblet", "Goblet squat"],
    ["air squat|air squats", "Air squat"],
    ["souleve de terre|deadlift|sdt", "Soulevé de terre"],
    ["souleve de terre roumain|rdl", "Soulevé de terre roumain"],
    ["developpe couche|bench|bench press|dc", "Développé couché"],
    ["developpe militaire|overhead press|ohp", "Développé militaire"],
    ["developpe incline", "Développé incliné"],
    ["rowing barre|barbell row", "Rowing barre"],
    ["rowing haltere|rowing halteres", "Rowing haltère"],
    ["tirage vertical|lat pulldown", "Tirage vertical"],
    ["tractions|traction|pull ups|pullups", "Tractions"],
    ["pompes|pompe|push ups|pushups", "Pompes"],
    ["dips", "Dips"],
    ["fentes|fente|lunges", "Fentes"],
    ["fentes marchees", "Fentes marchées"],
    ["fentes bulgares|bulgarian split squat", "Fentes bulgares"],
    ["hip thrust|hip thrusts", "Hip thrust"],
    ["pont fessier", "Pont fessier"],
    ["gainage|planche|plank", "Gainage"],
    ["gainage lateral", "Gainage latéral"],
    ["burpees|burpee", "Burpees"],
    ["mollets", "Mollets"],
    ["curl biceps|curl", "Curl biceps"],
    ["extension triceps", "Extension triceps"],
    ["presse a cuisses|leg press", "Presse à cuisses"],
    ["leg curl", "Leg curl"],
    ["leg extension", "Leg extension"],
    ["kettlebell swing|kb swing|kb swings|swing|swings", "Kettlebell swing"],
    ["thrusters|thruster", "Thrusters"],
    ["box jumps|box jump", "Box jumps"],
    ["sit ups|sit up|abdos", "Sit-ups"],
    ["crunchs|crunch", "Crunchs"],
    ["russian twist", "Russian twist"],
    ["face pull", "Face pull"],
    ["elevations laterales", "Élévations latérales"],
    ["step ups|step up", "Step-ups"],
  ] as const
).forEach(([aliases, name]) => def(aliases, { kind: "ex", name }));

// Les exercices courants, pour la bibliothèque (maquette NAME_SUGGEST.ex).
export const COMMON_EXERCISES = [
  "Squat",
  "Soulevé de terre",
  "Développé couché",
  "Rowing barre",
  "Tractions",
  "Pompes",
  "Fentes",
  "Fentes bulgares",
  "Hip thrust",
  "Gainage",
  "Kettlebell swing",
  "Burpees",
  "Thrusters",
  "Box jumps",
  "Développé militaire",
  "Mollets",
];

function lookup(words: string[], c: Ctx): { entry: Entry; len: number } | null {
  for (let len = Math.min(4, words.length); len >= 1; len--) {
    const key = words.slice(0, len).join(" ");
    const entry = c.learned.get(key) ?? NAMES.get(key);
    if (entry) return { entry, len };
  }
  return null;
}

// --- Récupérations ---------------------------------------------------------------------------------------
const REST_VALUE = String.raw`(${DUR_SRC}|\d+(?:[.,]\d+)?\s*(?:km|m)\b|\d+)(?:\s*(?:en\s+)?(trot|trottinee|trottinant|footing|marche|marchee|marchant|actif|active|passif|passive|arret|statique|complet|complete|debout|descente))?`;
const REST_WORD = String.raw`(?:recuperation|recup|rec|repos|pause|r)\s*[:=]?\s*`;
const REST_IN = new RegExp(String.raw`\s` + REST_WORD + REST_VALUE);
const REST_ONLY = new RegExp("^" + REST_WORD + REST_VALUE + "$");

function restStep(value: string, mode: string | undefined, strength: boolean): MStep {
  let measure: MMeasure;
  const sec = durToSec(value);
  const d = distOf(value);
  if (sec !== null) measure = { type: "time", v: sec };
  else if (d !== null) measure = { type: "dist", v: d };
  else {
    const n = +value;
    measure = n >= 100 ? { type: "dist", v: n } : { type: "time", v: n < 10 ? n * 60 : n };
  }
  const md = mode ?? "";
  // « Récup trottinée » s'écrit « Récup » (jamais « trottinée », tranche 1).
  const name = /^(marche|marchee|marchant)$/.test(md)
    ? "Récup marchée"
    : /^(arret|statique|complet|complete|passif|passive|debout)$/.test(md) || (strength && !md)
      ? "Repos"
      : "Récup";
  return mkStep("rest", { name, measure, note: md === "descente" ? "en descente" : null });
}

// --- Allures nommées -----------------------------------------------------------------------------------------
const NAMED: [RegExp, (word: string) => string][] = [
  [
    /\ballure\s+(10 ?km|5 ?km|semi|marathon|seuil|course|hyrox|specifique|cible)\b/,
    (w) => `allure ${w.replace(/(\d+) ?km/, "$1 km").replace("specifique", "spécifique")}`,
  ],
  [/\b(seuil|tempo)\b/, () => "allure seuil"],
  [/\bvma\b/, () => "VMA"],
  [/\b(marathon)\b/, () => "allure marathon"],
  [/\b(semi)\b/, () => "allure semi"],
  [/\b(facile|souple|tranquille|cool|lent|aise)\b/, () => "facile"],
  [/\b(vite|rapide|fast|dynamique)\b/, () => "vite"],
  [/\b(sprint|a fond|all ?out)\b/, () => "à fond"],
];
const NAMED_ONLY =
  /^(?:allure\s+)?(?:seuil|tempo|vma|marathon|semi|facile|souple|vite|rapide|sprint)$/;
const STOP = new Set([
  "a",
  "de",
  "du",
  "des",
  "d",
  "en",
  "et",
  "avec",
  "au",
  "aux",
  "le",
  "la",
  "les",
  "l",
  "sur",
  "par",
  "pour",
  "x",
  "reps",
  "rep",
  "repetitions",
  "repetition",
  "fois",
  "allure",
  "puis",
  "chaque",
  "min",
  "sec",
]);
const ROUND_FORMATS = new Set<string>(["superset", "circuit", "emom", "amrap", "fortime"]);
const HYROX_LOADED = new Set([
  "Sled Push",
  "Sled Pull",
  "Farmers Carry",
  "Sandbag Lunges",
  "Wall Balls",
]);

type Found = {
  target?: MTarget;
  sendoff?: number;
  pct?: { a: number; b: number | null; u: string | null };
  effort?: MTarget;
  load?: MTarget;
  official?: boolean;
  rest?: { v: string; mode: string | undefined };
  tempo?: string;
  sets?: number;
  hold?: number;
  dist?: number | null;
  reps?: string;
  repsList?: number[];
  named?: string;
  dur?: number | null;
};

const AMOUNT = "\u0001";

// Une étape seule : « 15' Z2 », « squat 4x8 70% r90s », « sled push 4x12,5 m », « vélo 1h Z2 ».
function parseStep(p: string, c: Ctx): MBlock[] | null {
  let s = " " + p + " ";
  const f: Found = {};
  const take = (re: RegExp, fn: (...m: string[]) => void) => {
    s = s.replace(re, (...m: unknown[]) => {
      fn(...(m.map((x) => (typeof x === "string" ? x : "")) as string[]));
      // Une marque à la place de la quantité lue : on sait ensuite si le nom l'entoure.
      return ` ${AMOUNT} `;
    });
  };
  const pace = (_m: string, a: string, b: string, d?: string, e?: string) => {
    if (f.target) return;
    const lo = +a * 60 + +b;
    const hi = d ? +d * 60 + +e! : null;
    f.target = {
      type: "pace",
      from: hi === null ? lo : Math.min(lo, hi),
      to: hi === null ? lo : Math.max(lo, hi),
      raw: hi ? null : `${+a}:${b}`,
    };
  };
  take(/(\d{1,2}(?:[.,]\d)?)\s*km\s*\/\s*h\b/, (_m, v) => {
    f.target = { type: "speed", kmh: parseFloat(v!.replace(",", ".")) };
  });
  take(/\bdepart\s*(?:toutes les\s*)?(\d{1,2})[:'](\d{2})"?/, (_m, a, b) => {
    f.sendoff = +a! * 60 + +b!;
  });
  take(/(?:@\s*|\ba\s+)?(\d{1,2})[:'](\d{2})\s*\/\s*(100|500)\s*m?\b/, (_m, a, b, n) => {
    f.target = { type: "per", sec: +a! * 60 + +b!, per: n === "500" ? 500 : 100 };
  });
  take(
    /(?:@\s*|\ba\s+|\ballure\s+)(\d{1,2})[:'](\d{2})(?:\s*(?:-|a)\s*(\d{1,2})[:'](\d{2}))?\s*(?:min)?\s*(?:\/\s*km|au km)?/,
    (m, a, b, d, e) => pace(m!, a!, b!, d || undefined, e || undefined),
  );
  take(
    /(\d{1,2})[:'](\d{2})(?:\s*(?:-|a)\s*(\d{1,2})[:'](\d{2}))?\s*(?:min)?\s*(?:\/\s*km|au km)/,
    (m, a, b, d, e) => pace(m!, a!, b!, d || undefined, e || undefined),
  );
  take(
    /(\d{2,3})(?:\s*-\s*(\d{2,3}))?\s*%(?:\s*(?:de la |de |du |d')?(vma|vam|fc ?max|fcm|ftp|pma|max|1rm|rm|css)\b)?/,
    (_m, a, b, u) => {
      f.pct = { a: +a!, b: b ? +b : null, u: u ? u.replace(/\s/g, "") : null };
    },
  );
  take(/(\d{2,3})(?:\s*-\s*(\d{2,3}))?\s*bpm\b/, (_m, a, b) => {
    f.target = f.target ?? { type: "bpm", from: +a!, to: b ? +b : +a! };
  });
  take(/\brpe\s*(\d{1,2}(?:[.,]5)?)\b/, (_m, v) => {
    f.effort = { type: "rpe", value: parseFloat(v!.replace(",", ".")) };
  });
  take(/(\d)\s*(?:rir\b|reps? en reserve)/, (_m, n) => {
    f.effort = { type: "rir", value: +n! };
  });
  take(/(\d{2,4})\s*(?:watts?|w)\b/, (_m, n) => {
    f.target = f.target ?? { type: "watts", w: +n! };
  });
  take(/\b(?:z|zone)\s*([1-7])\b/, (_m, n) => {
    f.target = f.target ?? { type: "zone", zone: +n! };
  });
  take(/(?:(\d)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*kg\b/, (_m, n, v) => {
    f.load = { type: "kg", kg: parseFloat(v!.replace(",", ".")), double: n ? +n : null };
  });
  take(/\b(poids du corps|pdc|bodyweight|bw)\b/, () => {
    f.load = { type: "bw" };
  });
  take(/\b(charge officielle|poids officiel|officielle|officiel|officiels|officielles)\b/, () => {
    f.official = true;
  });
  take(REST_IN, (_m, v, mode) => {
    f.rest = { v: v!, mode: mode || undefined };
  });
  take(/\btempo\s*(\d[-\s]?\d[-\s]?\d(?:[-\s]?\d)?)\b/, (_m, t) => {
    f.tempo = t!.replace(/[-\s]/g, "").split("").join("-");
  });
  take(new RegExp(String.raw`(\d{1,2})\s*x\s*(${DUR_SRC})`), (_m, n, d) => {
    f.sets = +n!;
    f.hold = durToSec(d!) ?? undefined;
  });
  take(/(\d{1,2})\s*x\s*(\d+(?:[.,]\d+)?\s*(?:km|m)\b)/, (_m, n, d) => {
    f.sets = +n!;
    f.dist = distOf(d!);
  });
  take(
    /(\d{1,2})\s*x\s*(max|\d{1,3}(?:\s*-\s*\d{1,3})?)(?:\s*(?:reps?|repetitions?)\b)?/,
    (_m, n, r) => {
      f.sets = +n!;
      f.reps = r === "max" ? "max" : r!.replace(/\s/g, "");
    },
  );
  take(/\b(\d{1,2}(?:\s*[-/]\s*\d{1,2}){2,7})\b/, (_m, l) => {
    f.repsList = l!.split(/[-/]/).map((x) => +x.trim());
  });
  for (const [re, make] of NAMED.slice(0, 1)) {
    take(re, (_m, w) => {
      f.named = f.named ?? make(w!);
    });
  }
  take(/(\d+(?:[.,]\d+)?)\s*(km|m)\b/, (m) => {
    if (f.dist === undefined || f.dist === null) f.dist = distOf(m!);
  });
  take(new RegExp(DUR_BASE), (m) => {
    if (f.dur === undefined || f.dur === null) f.dur = durToSec(m!);
  });
  take(/\b(\d{1,2}):(\d{2})\b/, (m, a, b) => {
    const hasAmount = (f.dist ?? null) !== null || (f.dur ?? null) !== null;
    if (hasAmount && !f.target) pace(m!, a!, b!);
    else if (f.dur === undefined || f.dur === null) f.dur = +a! * 60 + +b!;
  });
  for (const [re, make] of NAMED.slice(1)) {
    take(re, (_m, w) => {
      f.named = f.named ?? make(w!);
    });
  }

  // En musculation, un nombre seul après les séries est le poids en kg (« squat 4x8 20 »).
  const loneNums = (s.match(/(?<=^|[\s@=])\d+(?:[.,]\d+)?(?=\s|$)/g) ?? []).map((x) =>
    parseFloat(x.replace(",", ".")),
  );
  const words = s
    .replace(/[@:,;()=\u0001]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const bare = words.filter((w) => /^\d+$/.test(w)).map(Number);
  const nameWords = words.filter((w) => !/^\d/.test(w));
  const isStop = (w: string) => STOP.has(String(w).replace(/'/g, ""));
  while (nameWords.length && isStop(nameWords[0]!)) nameWords.shift();
  while (nameWords.length && isStop(nameWords[nameWords.length - 1]!)) nameWords.pop();
  const found = lookup(nameWords, c);
  const original = (list: string[]) => list.map((w) => c.orig.get(w) ?? w).join(" ");
  const extraWords = found ? nameWords.slice(found.len) : [];
  while (extraWords.length && isStop(extraWords[0]!)) extraWords.shift();
  const extra = original(extraWords);
  const strengthCtx = c.discipline === "strength" || ROUND_FORMATS.has(c.inGroup ?? "");
  // Des mots avant ET après une quantité (« Bois 2 litres d'eau », « Mange 3 h avant ») : une phrase,
  // pas « Nom quantité » (relecture finale de la tranche 3).
  let named = false;
  let between = false;
  let wrapped = false;
  for (const token of s
    .replace(/[@:,;()=]/g, " ")
    .split(/\s+/)
    .filter(Boolean)) {
    if (token === AMOUNT || /^\d/.test(token)) {
      if (named) between = true;
    } else if (!isStop(token)) {
      if (between) wrapped = true;
      named = true;
    }
  }
  const hasSets = f.sets !== undefined || !!f.repsList;
  const dist = f.dist ?? null;
  const dur = f.dur ?? null;

  // Une récupération seule : « récup 2 min », « repos 1'30 ».
  if (f.rest && !nameWords.length && dur === null && dist === null && !hasSets && !bare.length) {
    return [restStep(f.rest.v, f.rest.mode, strengthCtx)];
  }

  let kind: Kind;
  let name: string;
  let role: MStep["role"] = null;
  let ask = false;
  // Un mot connu suivi d'une phrase, sans aucune quantité (« Marche si douleur au genou », « Push
  // fort sur la fin ») : un conseil, pas une étape.
  const noAmount =
    dur === null &&
    dist === null &&
    !hasSets &&
    f.hold === undefined &&
    !bare.length &&
    !f.load &&
    !f.target &&
    !f.pct &&
    !f.effort &&
    !f.named &&
    !f.rest &&
    !f.official;
  if (found && noAmount && extraWords.length >= 2) return null;
  if (found && found.entry.kind !== "ex") {
    kind = found.entry.kind;
    name = found.entry.name;
    role = found.entry.role ?? null;
    if (found.entry.erg && c.discipline !== "hyrox" && c.inGroup !== "circuit") kind = "sport";
    // Échauffement d'une séance de vélo ou de natation : c'est du vélo, pas de la course.
    if (kind === "run" && c.sport && (role === "warmup" || role === "cooldown")) kind = "sport";
  } else if (found) {
    kind = "ex";
    name = found.entry.name || cap(original(nameWords.slice(0, found.len)));
  } else if (!nameWords.length) {
    if (hasSets && !(dist !== null || f.hold !== undefined)) {
      if (c.discipline !== "strength" && !ROUND_FORMATS.has(c.inGroup ?? "")) return null;
      kind = "ex";
      name = "Exercice à choisir";
    } else if (
      dur !== null ||
      dist !== null ||
      f.hold !== undefined ||
      bare.some((n) => n >= 100)
    ) {
      if (c.sport) {
        kind = "sport";
        name = c.sport;
      } else {
        kind = "run";
        name = "Course";
        role = "run";
      }
    } else return null;
  } else {
    if (wrapped && !strengthCtx) return null;
    name = cap(original(nameWords));
    const countOnly = bare.length > 0 && dur === null && dist === null;
    if (hasSets || f.load || f.tempo || countOnly || strengthCtx) kind = "ex";
    else if (dist === null && dur === null) return null;
    else if (c.discipline === "running") {
      kind = "run";
      role = "run";
    } else {
      kind = dist !== null || (dur ?? 0) > 180 ? "sport" : "ex";
      ask = true;
    }
    if (kind === "ex" && !hasSets && !f.load && !countOnly && !strengthCtx) ask = true;
  }

  // Intensité : allure, zone, % ; pour un exercice, la charge.
  let target: MTarget | null = null;
  if (kind === "ex" || kind === "station") {
    target =
      f.load ??
      (f.pct ? { type: "pct", from: f.pct.a, to: f.pct.b ?? f.pct.a, unit: "max" } : null) ??
      f.effort ??
      null;
    if (kind === "station" && (!target || f.official) && HYROX_LOADED.has(name)) {
      target = { type: "official" };
    }
    if (kind === "ex" && !target) {
      const kg = (hasSets ? loneNums : loneNums.length >= 2 ? loneNums.slice(1) : [])[0];
      if (kg !== undefined && kg > 0) target = { type: "kg", kg, double: null };
    }
  } else if (f.target) target = f.target;
  else if (f.pct) {
    const from = f.pct.a;
    const to = f.pct.b ?? f.pct.a;
    const u = f.pct.u ?? "";
    if (/^(fcmax|fcm)$/.test(u)) target = { type: "pct", from, to, unit: "fcmax" };
    else if (/^(ftp|pma)$/.test(u) || (!u && /^(Vélo|Assault bike)$/.test(name))) {
      target = { type: "pct", from, to, unit: "ftp" };
    } else if (kind === "run" || /^(vma|vam)$/.test(u))
      target = { type: "pct", from, to, unit: "vma" };
    else target = { type: "pct", from, to, unit: "free" };
  } else if (f.named) target = { type: "named", label: f.named };
  else if (f.effort) target = f.effort;
  // En natation, « @1:45 » ne veut pas dire une allure au km : c'est le départ de chaque répétition.
  if (name === "Natation" && target?.type === "pace" && target.raw) {
    const [mm, ss] = target.raw.split(":");
    target = { type: "sendoff", sec: +mm! * 60 + +ss! };
  }
  if (f.sendoff) target = { type: "sendoff", sec: f.sendoff };

  const note =
    [extra, f.tempo && kind !== "ex" ? `tempo ${f.tempo}` : ""].filter(Boolean).join(" ") || null;
  if (kind === "ex") {
    const o: Partial<MStep> = {
      name,
      sets: f.sets ?? (f.repsList ? f.repsList.length : null),
      reps: f.reps ?? null,
      repsList: f.repsList ?? null,
      hold: f.hold ?? null,
      dist: null,
      target,
      rest: null,
      tempo: f.tempo ?? null,
      note,
      ask,
    };
    if (f.sets !== undefined && dist !== null && f.hold === undefined && !f.reps) o.dist = dist;
    if (!hasSets) {
      if (bare.length) o.reps = String(bare[0]);
      else if (dur !== null) o.hold = dur;
      else if (dist !== null) o.dist = dist;
    }
    if (f.rest) {
      const r = restStep(f.rest.v, f.rest.mode, true);
      if (r.measure?.type === "time") o.rest = r.measure.v;
    }
    if (
      !o.reps &&
      !o.repsList &&
      (o.hold ?? null) === null &&
      !o.dist &&
      (o.sets ?? null) === null &&
      !ROUND_FORMATS.has(c.inGroup ?? "") &&
      !target
    ) {
      return null;
    }
    return [mkStep("ex", o)];
  }
  let measure: MMeasure | null = null;
  let sets: number | null = null;
  const big = bare.find((n) => n >= 100);
  if (dist !== null) measure = { type: "dist", v: dist };
  else if (dur !== null) measure = { type: "time", v: dur };
  else if (f.hold !== undefined) measure = { type: "time", v: f.hold };
  else if (kind === "station" && (f.reps || bare.length))
    measure = { type: "reps", v: +(f.reps ?? bare[0]!) };
  else if (big !== undefined && kind !== "station") measure = { type: "dist", v: big };
  else if (bare.length) measure = { type: "count", v: bare[0]! };
  if (f.sets !== undefined && f.sets > 1) sets = f.sets;
  if (!measure && !found) return null;
  const step = mkStep(kind, {
    name,
    role,
    measure: measure ?? (kind === "station" ? null : { type: "open" }),
    sets,
    target,
    note,
    ask,
  });
  // « vélo 3x5' Z4 » : une étape d'endurance répétée devient une répétition.
  if (sets && kind !== "station") {
    step.sets = null;
    const items: MBlock[] = [step];
    if (f.rest) items.push(restStep(f.rest.v, f.rest.mode, false));
    return [mkGroup("repeat", { times: sets, items })];
  }
  const out: MBlock[] = [step];
  if (f.rest) out.push(restStep(f.rest.v, f.rest.mode, kind === "station"));
  return out;
}

// Coupe sur « + », « ; » et « puis », hors des parenthèses.
function splitTop(p: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i]!;
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === "+" || ch === ";")) {
      out.push(cur);
      cur = "";
      continue;
    }
    if (depth === 0 && p.startsWith(" puis ", i)) {
      out.push(cur);
      cur = "";
      i += 5;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

const GROUP_WORDS = String.raw`superset|super set|biset|bi-set|triset|tri-set|giant set|serie geante|circuit|emom|amrap|for time|fortime`;
const GROUP_HEAD = new RegExp(
  String.raw`^(?:${GROUP_WORDS})\b|^\d{1,2}\s*(?:tours?|rounds?|fois)\s*:`,
);
const noteOf = (p: string, c: Ctx) =>
  mkNote(
    cap(
      p
        .split(" ")
        .map((w) => c.orig.get(w) ?? w)
        .join(" "),
    ),
    true,
  );

function parseSeq(p: string, c: Ctx): MBlock[] {
  if (GROUP_HEAD.test(p)) return parseOne(p, c) ?? [noteOf(p, c)];
  return splitTop(p).flatMap((part) => parseOne(part, c) ?? [noteOf(part, c)]);
}

function parseNamedGroup(word: string, tail: string, c: Ctx): MBlock[] {
  const format: GroupFormat =
    word === "circuit"
      ? "circuit"
      : word === "emom"
        ? "emom"
        : word === "amrap"
          ? "amrap"
          : /^for/.test(word)
            ? "fortime"
            : "superset";
  const timed = format === "emom" || format === "amrap" || format === "fortime";
  const idx = tail.indexOf(":");
  const g: { times: number | null; dur: number | null; rest: number | null; title: string | null } =
    {
      times: null,
      dur: null,
      rest: null,
      title: null,
    };
  const patterns: [RegExp, (m: RegExpExecArray) => void][] = [
    [/^(\d{1,2})\s*(?:tours?|rounds?|fois|series?)\b/, (m) => (g.times = +m[1]!)],
    [/^x\s*(\d{1,2})\b/, (m) => (g.times = +m[1]!)],
    [
      new RegExp("^" + REST_WORD + REST_VALUE),
      (m) => {
        const r = restStep(m[1]!, m[2] || undefined, true);
        if (r.measure?.type === "time") g.rest = r.measure.v;
      },
    ],
    [/^(?:de|en|avec|a|cap|sur|pendant|limite|time cap)\b/, () => undefined],
  ];
  if (timed)
    patterns.splice(2, 0, [new RegExp("^(?:" + DUR_SRC + ")"), (m) => (g.dur = durToSec(m[0]))]);
  let head = (idx >= 0 ? tail.slice(0, idx) : tail).trim();
  const unknown: string[] = [];
  for (let guard = 0; head && guard < 12; guard++) {
    const hit = patterns.find(([re]) => re.test(head));
    if (hit) {
      const m = hit[0].exec(head)!;
      hit[1](m);
      head = head.slice(m[0].length).trim();
      continue;
    }
    if (idx < 0) break;
    const sp = head.indexOf(" ");
    unknown.push(sp < 0 ? head : head.slice(0, sp));
    head = sp < 0 ? "" : head.slice(sp + 1).trim();
  }
  let body: string;
  if (idx >= 0) {
    body = tail.slice(idx + 1);
    if (unknown.length) g.title = cap(unknown.map((w) => c.orig.get(w) ?? w).join(" "));
  } else body = head;
  const inner: Ctx = { ...c, inGroup: format };
  const items = body
    .split(/\+|,|;| puis /)
    .map((x) => x.trim())
    .filter(Boolean)
    .flatMap((part) => parseOne(part, inner) ?? [noteOf(part, c)]);
  // « développé couché 4x10 + rowing 4x10 » en superset : les séries deviennent les tours du bloc.
  if (!timed) {
    const sets = items.flatMap((b) => (b.t === "step" && b.sets ? [b.sets] : []));
    if (g.times === null && sets.length) g.times = Math.max(...sets);
    items.forEach((b) => {
      if (b.t === "step" && b.kind === "ex") {
        b.sets = null;
        b.repsList = b.repsList ? [b.repsList[0]!] : null;
      }
    });
  }
  return [
    mkGroup(format, {
      times: g.times ?? (timed ? 1 : 3),
      dur: g.dur,
      rest: g.rest,
      title: g.title,
      items,
    }),
  ];
}

function parseOne(raw: string, c: Ctx): MBlock[] | null {
  const p = raw.trim().replace(/^[-•]\s*/, "");
  if (!p) return [];
  let m: RegExpExecArray | null;
  if ((m = new RegExp(String.raw`^(${GROUP_WORDS})\b\s*(.*)$`).exec(p))) {
    return parseNamedGroup(m[1]!.replace(/\s|-/g, "").replace("fortime", "for time"), m[2]!, c);
  }
  if ((m = /^(\d{1,2})\s*(?:tours?|rounds?|fois)\s*:\s*(.+)$/.exec(p))) {
    const items = parseSeq(m[2]!.replace(/,/g, "+"), { ...c, inGroup: "circuit" });
    const endurance = items.every(
      (b) => b.t !== "step" || b.kind === "run" || b.kind === "rest" || b.kind === "sport",
    );
    return [mkGroup(endurance ? "repeat" : "circuit", { times: +m[1]!, items })];
  }
  // « 3x(4x400 r200) R3' », « vélo 3x(8' 90% FTP r4') » : un bloc dans un bloc.
  if ((m = /^(?:([a-z][a-z' -]*?)\s+)?(\d{1,2})\s*x\s*\((.+)\)\s*(.*)$/.exec(p))) {
    const name = (m[1] ?? "").trim();
    const body = name
      ? splitTop(m[3]!)
          .map((part) =>
            REST_ONLY.test(part) || /^(\d{1,2})\s*x\s*\(/.test(part) ? part : `${name} ${part}`,
          )
          .join(" + ")
      : m[3]!;
    const items = parseSeq(body, c);
    const tail = m[4]!.trim();
    if (tail) {
      const r = REST_ONLY.exec(tail);
      items.push(r ? restStep(r[1]!, r[2] || undefined, false) : noteOf(tail, c));
    }
    return [mkGroup("repeat", { times: +m[2]!, items })];
  }
  // « 10x30/30 » : effort puis récupération, en secondes.
  if (
    (m =
      /^(?:([a-z][a-z' -]*?)\s+)?(\d{1,2})\s*x\s*(\d{1,3})\s*(?:sec|s|")?\s*\/\s*(\d{1,3})\s*(?:sec|s|")?(?:\s+(.*))?$/.exec(
        p,
      ))
  ) {
    const work = parseStep(`${m[1] ?? ""} ${m[3]} s ${m[5] ?? "vite"}`.trim(), c);
    if (work) {
      return [
        mkGroup("repeat", {
          times: +m[2]!,
          items: [...work, restStep(`${m[4]} s`, undefined, false)],
        }),
      ];
    }
  }
  // « 6x1000 r2' @4:10 », « natation 10x100 r20s », « 3x10' seuil r2' ».
  if (
    (m =
      /^(?:([a-z][a-z' -]*?)\s+)?(\d{1,2})\s*x\s*(\d+(?:[.,]\d+)?)\s*(km\b|m\b|h\d{0,2}(?![a-z0-9])|minutes?\b|min\b|mn\b|'\d{0,2}"?|secondes?\b|sec\b|s\b|")?\s*(.*)$/.exec(
        p,
      ))
  ) {
    const name = (m[1] ?? "").trim();
    const unit = m[4] ?? "";
    const known = name ? lookup(name.split(" "), c) : null;
    const endurance =
      !name ||
      (known &&
        known.entry.kind !== "ex" &&
        known.entry.kind !== "station" &&
        known.len === name.split(" ").length) ||
      NAMED_ONLY.test(name);
    if (
      endurance &&
      (unit || parseFloat(m[3]!) >= 50) &&
      !(c.discipline === "strength" && !name && !unit && !c.sport)
    ) {
      const amount = unit ? (/^['"]/.test(unit) ? m[3] + unit : `${m[3]} ${unit}`) : `${m[3]} m`;
      const items = parseStep(`${name} ${amount} ${m[5] ?? ""}`.trim(), c);
      if (items) return [mkGroup("repeat", { times: +m[2]!, items })];
    }
  }
  return parseStep(p, c);
}

// --- Le contexte de la maquette ------------------------------------------------------------------------
const OTHER_NAMES: Partial<Record<Sport, string>> = {
  cycling: "Vélo",
  swimming: "Natation",
  walking: "Marche",
  rope: "Corde à sauter",
  mobility: "Mobilité",
};

function contextOf(raw: string, ctx: ParseContext): Ctx {
  const orig = new Map<string, string>();
  raw.split(/[\s,;:+()]+/).forEach((w) => {
    const k = plain(w).replace(/[^a-z0-9']/g, "");
    if (k && !orig.has(k)) orig.set(k, w.replace(/[^\p{L}\p{N}'-]/gu, ""));
  });
  const learned = new Map<string, Entry>();
  for (const word of ctx.learned ?? []) {
    learned.set(word.key, { kind: word.kind === "sport" ? "sport" : "ex", name: word.name });
  }
  const discipline =
    ctx.sport === "running" || ctx.sport === "strength" || ctx.sport === "hyrox"
      ? ctx.sport
      : "other";
  return {
    discipline,
    sport: discipline === "other" ? (OTHER_NAMES[ctx.sport] ?? ctx.sportName ?? "Autre") : null,
    inGroup: ctx.inGroup ?? null,
    orig,
    learned,
  };
}

// --- Traduction en blocs v3 --------------------------------------------------------------------------------
const SPORT_OF: Record<string, Sport> = {
  Vélo: "cycling",
  Natation: "swimming",
  Marche: "walking",
  "Marche inclinée": "walking",
  "Corde à sauter": "rope",
  Mobilité: "mobility",
  Étirements: "mobility",
};
const STATION_OF: Record<string, HyroxStation> = {
  SkiErg: "skierg",
  "Sled Push": "sled_push",
  "Sled Pull": "sled_pull",
  "Burpee Broad Jumps": "burpee_broad_jumps",
  Rameur: "rowing",
  "Farmers Carry": "farmers_carry",
  "Sandbag Lunges": "sandbag_lunges",
  "Wall Balls": "wall_balls",
};

type Out = { ctx: ParseContext; library: Map<string, { id: string; name: string }> };

function targetV3(target: MTarget | null): Target | undefined {
  if (!target) return undefined;
  switch (target.type) {
    case "pace":
      return { type: "pace", fromSecPerKm: target.from, toSecPerKm: target.to };
    case "speed":
      return { type: "speed", fromKmh: target.kmh, toKmh: target.kmh };
    case "per":
      return target.per === 100
        ? { type: "pace100", fromSec: target.sec, toSec: target.sec }
        : { type: "pace500", fromSec: target.sec, toSec: target.sec };
    case "bpm":
      return { type: "hr", bpmFrom: target.from, bpmTo: target.to };
    case "zone":
      return { type: "hr", zone: target.zone };
    case "pct":
      switch (target.unit) {
        case "vma":
          return { type: "vma", from: target.from, to: target.to };
        case "ftp":
          return { type: "ftp", from: target.from, to: target.to };
        case "fcmax":
          return { type: "hrPercent", from: target.from, to: target.to };
        default:
          return {
            type: "named",
            name: target.from === target.to ? `${target.from} %` : `${target.from}-${target.to} %`,
          };
      }
    case "watts":
      return { type: "watts", from: target.w, to: target.w };
    case "rpe":
      return { type: "rpe", value: target.value };
    case "named":
      return { type: "named", name: target.label };
    default:
      return undefined;
  }
}

function measureV3(measure: MMeasure | null): Step["measure"] {
  if (!measure) return { type: "open" };
  switch (measure.type) {
    case "time":
      return { type: "time", seconds: Math.round(measure.v) };
    case "dist":
      return { type: "distance", meters: measure.v };
    case "reps":
      return { type: "reps", reps: measure.v };
    case "count":
      return { type: "count", count: measure.v };
    case "open":
      return { type: "open" };
  }
}

const noteText = (note: string | null) => (note ? note.slice(0, 200) : undefined);

function stepV3(m: MStep, out: Out): Step {
  const session = out.ctx.sport;
  const base = { id: newBlockId(), t: "step" as const };
  const measure = measureV3(m.measure);
  const target = targetV3(m.target);
  const note = noteText(m.note);
  if (m.kind === "rest") {
    return {
      ...base,
      role: m.name === "Repos" ? "rest" : "recovery",
      ...(m.name === "Récup marchée" ? { name: m.name } : {}),
      measure,
      ...(note ? { note } : {}),
    };
  }
  if (m.kind === "station") {
    const station = STATION_OF[m.name]!;
    const rule = HYROX_STATION_RULES[station];
    const official: Step["measure"] =
      rule.reps !== undefined
        ? { type: "reps", reps: rule.reps }
        : { type: "distance", meters: rule.meters ?? 100 };
    const load =
      m.target?.type === "kg"
        ? { type: "kg" as const, kg: m.target.kg }
        : m.target?.type === "official" || (rule.loadKg && !m.target)
          ? { type: "official" as const }
          : undefined;
    return {
      ...base,
      role: "work",
      sport: "hyrox",
      station,
      ...(m.sets && m.sets > 1 ? { sets: m.sets } : {}),
      measure: m.measure ? measure : official,
      ...(load ? { load } : {}),
      ...(note ? { note } : {}),
    };
  }
  const role: Step["role"] =
    m.role === "warmup" ? "warmup" : m.role === "cooldown" ? "cooldown" : "work";
  if (m.kind === "run") {
    const defaultName =
      (role === "work" && m.name === "Course") ||
      (role === "warmup" && m.name === "Échauffement") ||
      (role === "cooldown" && m.name === "Retour au calme");
    return {
      ...base,
      role,
      ...(session === "running" ? {} : { sport: "running" as const }),
      ...(defaultName ? {} : { name: m.name.slice(0, 60) }),
      measure,
      ...(target ? { target } : {}),
      ...(note ? { note } : {}),
    };
  }
  // Un autre sport ; l'échauffement d'une séance de vélo est du vélo.
  const soft = role === "warmup" || role === "cooldown";
  const sport: Sport = soft ? session : (SPORT_OF[m.name] ?? "other");
  const sameAsSession = sport === session && (sport !== "other" || m.name === out.ctx.sportName);
  const defaultName = soft || (sport !== "other" && m.name === sportLabels[sport]);
  return {
    ...base,
    role,
    ...(sameAsSession ? {} : { sport }),
    ...(defaultName ? {} : { name: m.name.slice(0, 60) }),
    measure,
    ...(target ? { target } : {}),
    ...(note ? { note } : {}),
  };
}

function quantity(m: MStep, index: number): Partial<BlockSet> {
  const reps = m.repsList ? String(m.repsList[index] ?? m.repsList[m.repsList.length - 1]) : m.reps;
  if (reps === "max") return { toFailure: true };
  if (reps) {
    const [lo, hi] = reps.split("-").map(Number);
    return hi !== undefined && hi !== lo ? { repsMin: lo!, repsMax: hi } : { repsMin: lo! };
  }
  if (m.hold !== null && m.hold !== undefined) return { seconds: m.hold };
  if (m.dist) return { meters: m.dist };
  return {};
}

function exerciseV3(m: MStep, out: Out, inRounds: boolean): Exercise {
  const count = inRounds ? 1 : Math.max(1, m.sets ?? (m.repsList ? m.repsList.length : 1));
  const target = m.target;
  const loadMode: Exercise["loadMode"] =
    target?.type === "pct" ? "pct" : target?.type === "bw" ? "bw" : "kg";
  const load: Partial<BlockSet> =
    target?.type === "kg"
      ? { kg: target.kg }
      : target?.type === "pct"
        ? { pct: target.from }
        : target?.type === "rpe"
          ? { rpe: target.value }
          : target?.type === "rir"
            ? { rir: target.value }
            : {};
  const sets: BlockSet[] = Array.from({ length: count }, (_, i) => ({
    type: "normal" as const,
    ...quantity(m, i),
    ...load,
  }));
  const known = out.library.get(wordKey(m.name));
  const note = [
    m.note,
    target?.type === "kg" && target.double
      ? `${target.double} × ${String(target.kg).replace(".", ",")} kg`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    id: newBlockId(),
    t: "exercise",
    ...(known ? { exerciseId: known.id } : {}),
    name: (known?.name ?? m.name).slice(0, 80),
    loadMode,
    sets,
    ...(m.rest !== null && m.rest !== undefined && !inRounds ? { restSec: m.rest } : {}),
    ...(m.tempo ? { tempo: m.tempo.slice(0, 20) } : {}),
    ...(note ? { note: note.slice(0, 200) } : {}),
  };
}

function textV3(text: string): TextBlock3 | null {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((line) => line.slice(0, 1000));
  return lines.length > 0 ? { id: newBlockId(), t: "text", lines } : null;
}

function groupV3(m: MGroup, out: Out): Group | null {
  const inRounds = ROUND_FORMATS.has(m.format);
  let sendoff: number | undefined;
  const items = m.items.flatMap((child) => {
    if (child.t === "step" && child.target?.type === "sendoff") {
      sendoff = child.target.sec;
      return blockV3({ ...child, target: null }, out, inRounds);
    }
    return blockV3(child, out, inRounds);
  });
  if (items.length === 0) return null;
  const timed = m.format === "emom" || m.format === "amrap";
  return {
    id: newBlockId(),
    t: "group",
    format: m.format,
    ...(m.format === "repeat" || m.format === "superset" || m.format === "circuit" || m.times > 1
      ? { times: m.times }
      : {}),
    ...(timed && m.dur ? { minutes: Math.max(1, Math.round(m.dur / 60)) } : {}),
    ...(m.format === "fortime" && m.dur ? { timeCapSec: m.dur } : {}),
    ...(m.rest !== null ? { restSec: m.rest } : {}),
    ...(sendoff !== undefined && m.format === "repeat" ? { sendoffSec: sendoff } : {}),
    ...(m.title ? { title: m.title.slice(0, 120) } : {}),
    items,
  };
}

function blockV3(m: MBlock, out: Out, inRounds = false): Block[] {
  if (m.t === "note") {
    const text = textV3(m.text);
    return text ? [text] : [];
  }
  if (m.t === "group") {
    const group = groupV3(m, out);
    return group ? [group] : [];
  }
  if (m.kind === "ex") return [exerciseV3(m, out, inRounds)];
  if (m.target?.type === "sendoff") {
    const sec = m.target.sec;
    const note = `départ toutes les ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    return [stepV3({ ...m, target: null, note: [m.note, note].filter(Boolean).join(" · ") }, out)];
  }
  return [stepV3(m, out)];
}

function questionsOf(items: MBlock[], into: Map<string, Question>) {
  for (const block of items) {
    if (block.t === "group") questionsOf(block.items, into);
    else if (block.t === "step" && block.ask) {
      const key = wordKey(block.name);
      if (!into.has(key)) into.set(key, { key, name: block.name });
    }
  }
}

// Une ligne et ses blocs : si l'un d'eux sort des bornes du format v3, toute la ligne reste en texte.
function translate(source: string, items: MBlock[], out: Out): Block[] {
  const inRounds = ROUND_FORMATS.has(out.ctx.inGroup ?? "");
  const blocks = items.flatMap((item) => blockV3(item, out, inRounds));
  if (blocks.every((block) => blockSchema.safeParse(block).success)) return blocks;
  const text = textV3(source);
  return text ? [text] : [];
}

function outOf(ctx: ParseContext): Out {
  const library = new Map<string, { id: string; name: string }>();
  for (const exercise of ctx.library ?? []) {
    const key = wordKey(exercise.name);
    if (!library.has(key)) library.set(key, exercise);
  }
  return { ctx, library };
}

function parseRaw(raw: string, ctx: ParseContext): MBlock[] {
  const m = /^(?:note|n)\s*:\s*(.+)$/i.exec(raw);
  if (m) return [mkNote(m[1]!.trim())];
  const items = parseSeq(plain(raw), contextOf(raw, ctx));
  // Rien de compris : la ligne telle quelle.
  if (items.length === 1 && items[0]!.t === "note") return [mkNote(raw)];
  return items;
}

// Une ligne (le bouton ↵ ou Entrée d'une ligne seule).
export function parseLine(
  text: string,
  ctx: ParseContext,
): { items: Block[]; questions: Question[] } {
  const raw = String(text ?? "").trim();
  if (!raw) return { items: [], questions: [] };
  const items = parseRaw(raw, ctx);
  const questions = new Map<string, Question>();
  questionsOf(items, questions);
  return { items: translate(raw, items, outOf(ctx)), questions: [...questions.values()] };
}

// --- Plusieurs lignes (« Écrire la séance », ui.js parseText) ---------------------------------------
const LIST_MARK = /^\s*(?:[-•*–]|\d{1,2}[.)])\s+/;

function naturalize(line: string): string {
  let l = line.replace(LIST_MARK, "").trim();
  // « 2 min de récup », « 90 s de repos » : la durée passe après le mot.
  l = l.replace(
    /(\d+(?:[.,]\d+)?\s*(?:minutes?|min|mn|secondes?|sec|s|km|m|'|"))\s+(?:de\s+|d')(r[ée]cup(?:[ée]ration)?|repos|pause)(?![a-zà-ÿ])/gi,
    "$2 $1",
  );
  // Dans un bloc à format, « et » sépare les exercices comme « + ».
  if (
    /:/.test(l) &&
    /^(?:superset|super set|biset|triset|circuit|emom|amrap|for time|\d{1,2}\s*(?:tours?|rounds?))\b/.test(
      plain(l),
    )
  ) {
    l = l.replace(/\s+et\s+/gi, " + ");
  }
  return l;
}

export function parseText(
  text: string,
  ctx: ParseContext,
): { items: Block[]; free: number; questions: Question[] } {
  const lines = String(text ?? "").split(/\r?\n/);
  const out = outOf(ctx);
  const questions = new Map<string, Question>();
  const blocks: Block[] = [];
  const one = (line: string): MBlock[] => {
    const raw = naturalize(line);
    if (!raw) return [];
    const items = parseRaw(raw, ctx);
    if (items.length === 1 && items[0]!.t === "note")
      return [mkNote(line.replace(LIST_MARK, "").trim())];
    return items;
  };
  const push = (source: string, items: MBlock[]) => {
    questionsOf(items, questions);
    blocks.push(...translate(source, items, out));
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const head =
      /^\s*(?:r[ée]p[ée]ter\s+)?(\d{1,2})\s*(fois|x|×|tours?|rounds?|s[ée]ries?)\s*:?\s*$/i.exec(
        line,
      );
    const named =
      /^\s*((?:superset|super set|triset|circuit|emom|amrap|for time)\b[^:]*):\s*$/i.exec(line);
    if (head || named) {
      const kids: string[] = [];
      let j = i + 1;
      while (
        j < lines.length &&
        lines[j]!.trim() &&
        (LIST_MARK.test(lines[j]!) || /^\s+/.test(lines[j]!))
      ) {
        kids.push(lines[j]!);
        j += 1;
      }
      if (kids.length) {
        const source = [line, ...kids].join("\n");
        if (head && !/tours?|rounds?/i.test(head[2]!)) {
          push(source, [mkGroup("repeat", { times: +head[1]!, items: kids.flatMap(one) })]);
        } else {
          const joined = `${head ? `circuit ${head[1]} tours` : named![1]}: ${kids.map(naturalize).join(" + ")}`;
          push(source, parseRaw(joined, ctx));
        }
        i = j;
        continue;
      }
    }
    push(line.replace(LIST_MARK, "").trim(), one(line));
    i += 1;
  }
  return {
    items: blocks,
    free: blocks.filter((block) => block.t === "text").length,
    questions: [...questions.values()],
  };
}

// Les stations, dans l'ordre officiel (pour la bibliothèque).
export const STATIONS_IN_ORDER: readonly HyroxStation[] = HYROX_STATIONS;
