import { hrZoneRange, kgFromPercent, paceRangeFromVma } from "../aims";
import { officialLoadKg } from "../hyrox-official";
import { PACE_MAX_SEC_PER_KM, PACE_MIN_SEC_PER_KM } from "../pace";
import type { AimContext } from "../program-publication";
import type { Block, Exercise, SessionContentV3, Step, Target } from "./schema";

// Geler les valeurs du sportif dans une séance en blocs, à la publication (tranche 2, tâche 6). Ce que
// l'éditeur montre en indication (« Zone 2 · 129–142 bpm », « 70 % · ≈ 56 kg ») devient la valeur
// enregistrée dans la version publiée, lue telle quelle par la fiche du sportif et le PDF. Règles
// reprises de la v2 : une plage de FC ou des watts déjà écrits restent (ce que le coach a vu) ; les kg
// d'un % viennent TOUJOURS du max du jour (BR-14) ; une charge officielle est TOUJOURS recalculée
// depuis la catégorie. Sans la donnée du sportif, la cible reste telle quelle.

const watts = (ftp: number, percent: number) => Math.round((ftp * percent) / 100);

function freezeTarget(target: Target, ctx: AimContext): Target {
  switch (target.type) {
    case "hr": {
      if (target.zone === undefined || target.bpmFrom !== undefined || ctx.hrMax === null)
        return target;
      const range = hrZoneRange(ctx.hrMax, target.zone);
      return range ? { ...target, ...range } : target;
    }
    case "vma": {
      if (!ctx.vmaKmh) return target;
      const pace = paceRangeFromVma(ctx.vmaKmh, target.from, target.to);
      const inRange = (sec: number) => sec >= PACE_MIN_SEC_PER_KM && sec <= PACE_MAX_SEC_PER_KM;
      if (!inRange(pace.fromSecPerKm) || !inRange(pace.toSecPerKm)) return target;
      return { type: "pace", ...pace, vmaPercent: { from: target.from, to: target.to } };
    }
    case "ftp": {
      if (target.watts || !ctx.ftpWatts) return target;
      const range = { from: watts(ctx.ftpWatts, target.from), to: watts(ctx.ftpWatts, target.to) };
      if (range.from < 1 || range.to > 2000) return target;
      return { ...target, watts: range };
    }
    default:
      return target;
  }
}

function freezeStep(step: Step, content: SessionContentV3, ctx: AimContext): Step {
  let frozen = step;
  if (step.target) {
    const target = freezeTarget(step.target, ctx);
    if (target !== step.target) frozen = { ...frozen, target };
  }
  const division = content.hyroxDivision ?? ctx.hyroxDivision;
  if (step.load?.type === "official" && step.station && division) {
    const kg = officialLoadKg(step.station, division, ctx.sex);
    if (kg !== null) frozen = { ...frozen, load: { type: "official", kg } };
  }
  return frozen;
}

function freezeExercise(exercise: Exercise, ctx: AimContext): Exercise {
  if (exercise.loadMode !== "pct") return exercise;
  const max = exercise.exerciseId ? ctx.maxByExercise.get(exercise.exerciseId) : undefined;
  if (!max) return exercise;
  return {
    ...exercise,
    sets: exercise.sets.map((set) =>
      set.pct !== undefined ? { ...set, kg: kgFromPercent(max.kg, set.pct) } : set,
    ),
  };
}

function freezeBlock(block: Block, content: SessionContentV3, ctx: AimContext): Block {
  switch (block.t) {
    case "step":
      return freezeStep(block, content, ctx);
    case "exercise":
      return freezeExercise(block, ctx);
    case "group":
      return { ...block, items: block.items.map((item) => freezeBlock(item, content, ctx)) };
    case "text":
      return block;
  }
}

export function freezeBlocks(content: SessionContentV3, ctx: AimContext): SessionContentV3 {
  return { ...content, items: content.items.map((block) => freezeBlock(block, content, ctx)) };
}
