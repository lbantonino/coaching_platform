import { hrZoneRange, kgFromPercent, paceRangeFromVma } from "../aims";
import { officialLoadKg, type AthleteSex } from "../hyrox-official";
import { formatPaceRange } from "../pace";
import type { HyroxDivision } from "../session-ids";
import { DEFAULT_PACE_ZONES, type PaceZone } from "../vma";
import { estimateBlocks, targetPace } from "./estimate";
import type { Exercise, Group, SessionContentV3, Sport, Step, Target } from "./schema";
import { blocksHeadline, formatDuration, formatNumber, formatTotalDistance } from "./text";

// Ce que l'éditeur montre à côté d'une valeur, d'après les repères du sportif (maquette v15) :
// « Zone 2 · 129–142 bpm », « 70 % · ≈ 70 kg », « dist. 3,1 km ». Rien n'est enregistré ici : la
// publication gèle les valeurs (tâche 6).

export type AthleteValues = {
  firstName: string;
  vmaKmh: number | null;
  hrMax: number | null;
  ftpWatts: number | null;
  // exerciseId → max (1RM) en kg.
  maxes: Record<string, number>;
  hyroxDivision: HyroxDivision | null;
  sex: AthleteSex;
};

const dash = (from: number, to: number, unit: string) =>
  `${from === to ? formatNumber(from) : `${formatNumber(from)}–${formatNumber(to)}`} ${unit}`;

// Allures nommées (OPEN-13) : la table par défaut des zones d'allure, « semi » avant « marathon ».
const NAMED_ZONES: [RegExp, PaceZone["kind"]][] = [
  [/endurance|facile/, "pace_easy"],
  [/semi/, "pace_half"],
  [/marathon/, "pace_marathon"],
  [/seuil/, "pace_threshold"],
  [/10 ?km/, "pace_10k"],
  [/5 ?km/, "pace_5k"],
];

function paceText(vmaKmh: number, from: number, to: number): string {
  const pace = paceRangeFromVma(vmaKmh, from, to);
  return `${formatPaceRange(pace.fromSecPerKm, pace.toSecPerKm)} /km`;
}

export function targetHint(target: Target, athlete: AthleteValues | null): string | null {
  // Une plage de FC ou des watts déjà enregistrés sont ceux que la publication garde (freeze.ts) :
  // l'indice les montre tels quels, pour que l'éditeur dise ce que le sportif verra.
  if (target.type === "hr" && target.zone !== undefined && target.bpmFrom !== undefined) {
    return dash(target.bpmFrom, target.bpmTo ?? target.bpmFrom, "bpm");
  }
  if (target.type === "ftp" && target.watts) return dash(target.watts.from, target.watts.to, "W");
  if (!athlete) return null;
  switch (target.type) {
    case "vma":
      return athlete.vmaKmh ? paceText(athlete.vmaKmh, target.from, target.to) : null;
    case "hr": {
      if (target.zone === undefined || !athlete.hrMax) return null;
      const range = hrZoneRange(athlete.hrMax, target.zone);
      return range ? dash(range.bpmFrom, range.bpmTo, "bpm") : null;
    }
    case "ftp":
      return athlete.ftpWatts
        ? dash(
            Math.round((athlete.ftpWatts * target.from) / 100),
            Math.round((athlete.ftpWatts * target.to) / 100),
            "W",
          )
        : null;
    case "named": {
      if (!athlete.vmaKmh) return null;
      const name = target.name.toLocaleLowerCase("fr");
      const kind = NAMED_ZONES.find(([pattern]) => pattern.test(name))?.[1];
      const zone = DEFAULT_PACE_ZONES.find((candidate) => candidate.kind === kind);
      return zone ? paceText(athlete.vmaKmh, zone.minPercent, zone.maxPercent) : null;
    }
    default:
      return null;
  }
}

// « ≈ 70 kg » pour un % du max ; « 152 kg » pour la charge officielle d'une station (catégorie de la
// séance, sinon celle du sportif).
export function loadHint(
  block: Step | Exercise,
  athlete: AthleteValues | null,
  division?: HyroxDivision,
): string | null {
  if (block.t === "exercise") {
    if (block.loadMode !== "pct" || !block.exerciseId) return null;
    const max = athlete?.maxes[block.exerciseId];
    const pct = (block.sets.find((set) => set.type === "normal") ?? block.sets[0])?.pct;
    return max && pct !== undefined ? `≈ ${formatNumber(kgFromPercent(max, pct))} kg` : null;
  }
  if (block.load?.type !== "official" || !block.station) return null;
  const category = division ?? athlete?.hyroxDivision ?? null;
  if (!category) return null;
  const kg = officialLoadKg(block.station, category, athlete?.sex ?? null);
  if (kg === null) return null;
  return block.station === "farmers_carry"
    ? `2 × ${formatNumber(kg)} kg`
    : `${formatNumber(kg)} kg`;
}

// Une étape de course en temps : « dist. 3,1 km » ; en distance : « temps 4 min 10 » (à 5 s près).
// Une étape sans sport à elle suit celui de la séance (`sport`) : seule la course à pied s'estime.
export function stepEstimateText(
  step: Step,
  athlete: AthleteValues | null,
  sport: Sport = "running",
): string | null {
  if (step.station || step.role === "recovery" || step.role === "rest") return null;
  if ((step.sport ?? sport) !== "running") return null;
  const pace = targetPace(step.target, athlete?.vmaKmh);
  if (!pace) return null;
  if (step.measure.type === "time") {
    return `dist. ${formatTotalDistance((step.measure.seconds / pace) * 1000)}`;
  }
  if (step.measure.type === "distance") {
    const seconds = Math.max(5, Math.round(((step.measure.meters / 1000) * pace) / 5) * 5);
    return `temps ${formatDuration(seconds)}`;
  }
  return null;
}

// À côté de « Répéter × 6 » : la course à pied qu'elle représente, à partir de 300 m.
export function repeatEstimateText(
  group: Group,
  athlete: AthleteValues | null,
  sport: Sport = "running",
): string | null {
  const content: SessionContentV3 = { format: "blocks", sport, items: [group] };
  const meters = estimateBlocks(content, { vmaKmh: athlete?.vmaKmh ?? undefined }).runMeters;
  return meters >= 300 ? `dist. ${formatTotalDistance(meters)}` : null;
}

export function sessionTotalsText(content: SessionContentV3, durationMinutes: number): string {
  return content.items.length === 0 ? "Séance vide." : blocksHeadline({ content, durationMinutes });
}
