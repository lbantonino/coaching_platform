import { z } from "zod";

import type { AimContext } from "../program-publication";
import { HYROX_DIVISIONS } from "../session-ids";

// Les fiches du PDF (tranche 6, maquette v18) : les fiches automatiques (une par séance de
// musculation différente, Hyrox, Repères) s'allument ou se coupent ; le coach ajoute les siennes en
// texte libre. Ces réglages vivent dans le plan (brouillon ou modèle) et sont figés à la publication.

export const FICHE_LIMITS = {
  off: 60,
  key: 120,
  mine: 20,
  title: 80,
  text: 4000,
} as const;

export const mineFicheSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  title: z.string().max(FICHE_LIMITS.title),
  text: z.string().max(FICHE_LIMITS.text),
  on: z.boolean(),
  // La fiche de « Mes fiches enregistrées » d'où elle vient, si elle en vient.
  from: z.uuid().optional(),
});

export const ficheSettingsSchema = z.object({
  // Clés des fiches automatiques coupées (« hyrox », « reperes », « force-… »).
  off: z.array(z.string().min(1).max(FICHE_LIMITS.key)).max(FICHE_LIMITS.off),
  mine: z.array(mineFicheSchema).max(FICHE_LIMITS.mine),
});

export type MineFiche = z.infer<typeof mineFicheSchema>;
export type FicheSettings = z.infer<typeof ficheSettingsSchema>;

export const EMPTY_FICHES: FicheSettings = { off: [], mine: [] };

const MINE_PREFIX = "mine-";

// Basculer une fiche : la fiche du coach bascule sa case ; une fiche automatique entre ou sort de off.
export function toggleFiche(settings: FicheSettings, key: string): FicheSettings {
  if (key.startsWith(MINE_PREFIX)) {
    const id = key.slice(MINE_PREFIX.length);
    return {
      ...settings,
      mine: settings.mine.map((fiche) => (fiche.id === id ? { ...fiche, on: !fiche.on } : fiche)),
    };
  }
  return {
    ...settings,
    off: settings.off.includes(key)
      ? settings.off.filter((candidate) => candidate !== key)
      : [...settings.off, key],
  };
}

export function addMineFiche(settings: FicheSettings, fiche: MineFiche): FicheSettings {
  return { ...settings, mine: [...settings.mine, fiche] };
}

export function updateMineFiche(
  settings: FicheSettings,
  id: string,
  change: { title: string; text: string },
): FicheSettings {
  return {
    ...settings,
    mine: settings.mine.map((fiche) => (fiche.id === id ? { ...fiche, ...change } : fiche)),
  };
}

export function removeMineFiche(settings: FicheSettings, id: string): FicheSettings {
  return { ...settings, mine: settings.mine.filter((fiche) => fiche.id !== id) };
}

// ---------------------------------------------------------------------------
// Les repères du sportif, figés dans la version publiée : la fiche « Repères » du PDF les lit sans
// relire son profil (le PDF reste celui de la version, même si la VMA change ensuite).
// ---------------------------------------------------------------------------
export const publishedReperesSchema = z.object({
  vmaKmh: z.number().positive().nullable(),
  ftpWatts: z.number().positive().nullable(),
  hrMax: z.number().positive().nullable(),
  maxes: z
    .array(z.object({ exerciseId: z.string(), name: z.string(), kg: z.number().positive() }))
    .max(200),
  // La catégorie Hyrox et le sexe qui ont servi aux charges des cartes (objectif du programme, sinon
  // catégorie du sportif) : la fiche Hyrox les reprend. Absents d'une version plus ancienne.
  hyroxDivision: z.enum(HYROX_DIVISIONS).optional().catch(undefined),
  sex: z.enum(["female", "male", "unspecified"]).optional().catch(undefined),
});

export type PublishedReperes = z.infer<typeof publishedReperesSchema>;

export function publicationReperes(
  ctx: AimContext,
  names: ReadonlyMap<string, string>,
): PublishedReperes {
  const maxes = [...ctx.maxByExercise.entries()]
    .flatMap(([exerciseId, max]) => {
      const name = names.get(exerciseId);
      return name ? [{ exerciseId, name, kg: Math.round(max.kg * 2) / 2 }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return {
    vmaKmh: ctx.vmaKmh ?? null,
    ftpWatts: ctx.ftpWatts ?? null,
    hrMax: ctx.hrMax,
    maxes,
    ...(ctx.hyroxDivision ? { hyroxDivision: ctx.hyroxDivision } : {}),
    ...(ctx.sex ? { sex: ctx.sex } : {}),
  };
}
