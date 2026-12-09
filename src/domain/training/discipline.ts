// Les quatre disciplines natives de Coory (docs/01, D-18), chacune avec sa couleur (D-23).
// Elles serviront partout : objectifs aujourd'hui, séances, programmes et calendrier ensuite.
export const DISCIPLINES = ["running", "strength", "hyrox", "hybrid"] as const;
export type Discipline = (typeof DISCIPLINES)[number];

// Discipline d'un programme ou d'un modèle de programme (tranche 5 « Création et modèles ») : les
// quatre, plus « other » (programme parti d'une page blanche, pas encore écrit, ou d'autres sports).
// Les autres usages (sportifs, séances encadrées) gardent les quatre.
export const PROGRAM_DISCIPLINES = [...DISCIPLINES, "other"] as const;
export type ProgramDiscipline = (typeof PROGRAM_DISCIPLINES)[number];

export const disciplineLabels: Record<Discipline, string> = {
  running: "Running",
  strength: "Musculation",
  hyrox: "Hyrox",
  hybrid: "Hybride",
};

// « Programme hybride » (D-180, demande d'Antonino du 14/11) : ce que le sportif lit dans les PDF de
// son programme. null : ancien programme sans discipline (v1).
const programKindLabels: Record<ProgramDiscipline, string> = {
  running: "Programme running",
  strength: "Programme musculation",
  hyrox: "Programme Hyrox",
  hybrid: "Programme hybride",
  other: "Programme",
};
export const programKindLabel = (discipline: ProgramDiscipline | null): string | null =>
  discipline ? programKindLabels[discipline] : null;

// La discipline choisie d'un programme, ou null tant qu'il n'en a pas (« other » : page blanche pas
// encore écrite, ou d'autres sports). Les écrans qui colorent ou filtrent par discipline passent par
// là ; « Autres sports » est ce qu'on en dit en toutes lettres (l'assistant).
export const chosenDiscipline = (discipline: ProgramDiscipline): Discipline | null =>
  discipline === "other" ? null : discipline;
export const programDisciplineLabel = (discipline: ProgramDiscipline): string =>
  discipline === "other" ? "Autres sports" : disciplineLabels[discipline];

// Classes de couleur par discipline (D-24), écrites en entier pour que Tailwind les trouve :
// carte neutre au contour légèrement coloré (29/10/2026 : la couleur va au titre et à l'icône, pas à
// la carte), fond d'avatar, cadre d'objectif, icône dans son cercle, texte coloré.
export const disciplineStyles = {
  running: {
    header: "border-run/35 bg-surface",
    avatar: "bg-[color-mix(in_srgb,var(--run)_24%,var(--surface))]",
    frame: "border-run",
    icon: "border border-run/50 bg-run-soft text-run",
    // Texte coloré : la version « texte » du jeton (identique en clair, plus lumineuse en sombre pour
    // garder 4,5:1 sur le fond teinté, recette du 11/11/2026).
    text: "text-run-text",
    // Point de 6 à 8 px devant le nom de la discipline (couleur pleine, maquette du 03/11/2026).
    dot: "bg-run-fill",
    // Carte d'une séance du programme (maquette « Sportifs », page 2c) : fond teinté et numéro plein.
    tint: "bg-run-soft",
    number: "bg-run-fill text-on-run-fill",
  },
  strength: {
    header: "border-strength/35 bg-surface",
    avatar: "bg-[color-mix(in_srgb,var(--strength)_24%,var(--surface))]",
    frame: "border-strength",
    icon: "border border-strength/50 bg-strength-soft text-strength",
    text: "text-strength-text",
    // Point de 6 à 8 px devant le nom de la discipline (couleur pleine, maquette du 03/11/2026).
    dot: "bg-strength-fill",
    // Carte d'une séance du programme (maquette « Sportifs », page 2c) : fond teinté et numéro plein.
    tint: "bg-strength-soft",
    number: "bg-strength-fill text-on-strength-fill",
  },
  hyrox: {
    header: "border-hyrox/35 bg-surface",
    avatar: "bg-[color-mix(in_srgb,var(--hyrox)_24%,var(--surface))]",
    frame: "border-hyrox",
    icon: "border border-hyrox/50 bg-hyrox-soft text-hyrox",
    text: "text-hyrox",
    // Point de 6 à 8 px devant le nom de la discipline (couleur pleine, maquette du 03/11/2026).
    dot: "bg-hyrox-fill",
    // Carte d'une séance du programme (maquette « Sportifs », page 2c) : fond teinté et numéro plein.
    tint: "bg-hyrox-soft",
    number: "bg-hyrox-fill text-on-hyrox-fill",
  },
  hybrid: {
    header: "border-hybrid/35 bg-surface",
    avatar: "bg-[color-mix(in_srgb,var(--hybrid)_24%,var(--surface))]",
    frame: "border-hybrid",
    icon: "border border-hybrid/50 bg-hybrid-soft text-hybrid",
    text: "text-hybrid",
    // Point de 6 à 8 px devant le nom de la discipline (couleur pleine, maquette du 03/11/2026).
    dot: "bg-hybrid-fill",
    // Carte d'une séance du programme (maquette « Sportifs », page 2c) : fond teinté et numéro plein.
    tint: "bg-hybrid-soft",
    number: "bg-hybrid-fill text-on-hybrid-fill",
  },
} as const satisfies Record<
  Discipline,
  Record<"header" | "avatar" | "frame" | "icon" | "text" | "dot" | "tint" | "number", string>
>;
