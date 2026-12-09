import type { HyroxDivision } from "../program-plan";
import { WEEKDAYS, type Weekday } from "../session-v2";
import {
  bookSession,
  type BookSessionInput,
  type BookSessionView,
  type BookTone,
} from "./book-session";
import {
  activeFiches,
  ficheContent,
  ficheKeyOf,
  NBSP,
  quoted,
  type BookFiche,
} from "./book-fiches";
import { splitDays } from "./book-layout";
import type { FicheSettings, PublishedReperes } from "./fiche-settings";

export type { BookSessionInput } from "./book-session";

// Le LIVRE du PDF (tranche 6, maquette v18) : la couverture avec son sommaire, une page par semaine,
// puis les fiches. Ce module décide de tout ce qui s'écrit (phrases, dates, numéros de page, liens)
// sans rien dessiner : le document React-PDF ne fait que mettre ce livre en page, au format
// téléphone ou A4. La même entrée sert à la version publiée, à un brouillon et à un modèle (sans
// sportif ni dates). Fonctions pures, testées par Vitest.

export type BookFormat = "phone" | "a4";

export type BookWeekInput = {
  index: number;
  // Nom de la semaine, sinon de sa phase (« Reprise »).
  name: string | null;
  light: boolean;
  // Jours fixes, ou « dans l'ordre » (le sportif choisit ses jours).
  fixed: boolean;
  sessions: BookSessionInput[];
};

export type BookInput = {
  title: string;
  // null : modèle, ou brouillon sans sportif.
  athleteName: string | null;
  // Numéro de la version publiée ; null pour un aperçu (brouillon, modèle).
  version: number | null;
  // Lundi de la semaine 1 ; null pour un modèle (« Semaine 1 à N », sans dates).
  startDate: string | null;
  sessionsPerWeek: number | null;
  weeks: BookWeekInput[];
  fiches: FicheSettings;
  reperes: PublishedReperes | null;
  // Catégorie Hyrox du programme (objectif) ou du sportif, pour la fiche Hyrox.
  hyroxDivision: HyroxDivision | null;
};

export type DayGroup = {
  key: string;
  // Le carré noir : le numéro du jour et le mois (« 30 », « NOV. »), ou le rang de la séance.
  box: { top: string; bottom: string };
  name: string;
  date: string | null;
  sessions: BookSessionInput[];
};

// Une séance sur sa page : sa vue, et le renvoi vers sa fiche (« → Charges semaine par semaine dans
// la fiche « Force et gainage », p. 10 »), un lien dans le fichier.
export type BookEntry = BookSessionView & { link: { text: string; anchor: string } | null };
export type BookDay = Omit<DayGroup, "sessions"> & { sessions: BookEntry[] };

export type TocRow = {
  title: string;
  sub: string;
  anchor: string;
  page: number;
  tone: BookTone | null;
};

type PageBase = { anchor: string; number: number; caption: string };

export type CoverPage = PageBase & {
  kind: "cover";
  title: string;
  lead: string;
  weeks: TocRow[];
  fiches: TocRow[];
};

export type WeekPage = PageBase & {
  kind: "week";
  week: number;
  heading: string;
  sub: string;
  restLine: string | null;
  days: BookDay[];
  // Semaine sans aucune séance écrite : « Semaine de repos. ».
  empty: boolean;
  // Feuille A4 « Semaine N (suite) ».
  continued: boolean;
};

export type FichePage = PageBase & { kind: "fiche"; fiche: BookFiche };
// A4 : deux fiches côte à côte sur une feuille.
export type FichesPage = PageBase & { kind: "fiches"; anchors: string[]; fiches: BookFiche[] };

export type BookPage = CoverPage | WeekPage | FichePage | FichesPage;

export type PdfBook = {
  documentTitle: string;
  fileName: string;
  header: { left: string; right: string };
  pages: BookPage[];
};

export const NO_ATHLETE = "Modèle sans sportif";

// --- Dates ------------------------------------------------------------------
const DAY_MS = 86_400_000;
export function addDaysIso(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
const fmt = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", ...options });
const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("fr-FR") + text.slice(1);
// « 30 nov. », « 30 novembre », « 24 janvier 2027 ».
export const shortDate = (iso: string) => fmt(iso, { day: "numeric", month: "short" });
export const longDate = (iso: string) => fmt(iso, { day: "numeric", month: "long" });
const yearDate = (iso: string) => fmt(iso, { day: "numeric", month: "long", year: "numeric" });

export function weekMondayOf(startDate: string | null, index: number): string | null {
  return startDate ? addDaysIso(startDate, 7 * (index - 1)) : null;
}

// « 30 nov. au 6 déc. » ; rien sans dates (modèle).
export function weekRange(monday: string | null): string {
  return monday ? `${shortDate(monday)} au ${shortDate(addDaysIso(monday, 6))}` : "";
}

const weekdayIso = (monday: string, day: Weekday) => addDaysIso(monday, WEEKDAYS.indexOf(day));
const weekdayName = (day: Weekday) =>
  capitalize(fmt(weekdayIso("2026-11-30", day), { weekday: "long" }));
const weekdayShort = (day: Weekday) =>
  fmt(weekdayIso("2026-11-30", day), { weekday: "short" }).toLocaleUpperCase("fr-FR");

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? "s" : ""}`;

// Une séance s'imprime si elle a quelque chose d'écrit.
export const isWritten = (session: BookSessionInput) => session.content.items.length > 0;

// --- Jours ------------------------------------------------------------------
// Jours fixes : un groupe par jour (un jour à plusieurs séances n'a qu'un seul nom), dans l'ordre de
// la semaine. Dans l'ordre : un groupe par séance (« Séance 2 »). Sans dates : « Mardi », sans date.
export function dayGroups(week: BookWeekInput, monday: string | null): DayGroup[] {
  const written = week.sessions.filter(isWritten);
  const byDay = new Map<Weekday, BookSessionInput[]>();
  const loose: DayGroup[] = [];
  written.forEach((session, i) => {
    if (week.fixed && session.day) {
      byDay.set(session.day, [...(byDay.get(session.day) ?? []), session]);
      return;
    }
    const rank = String(i + 1);
    loose.push({
      key: session.key,
      box: { top: rank, bottom: "" },
      name: `Séance ${rank}`,
      date: null,
      sessions: [session],
    });
  });
  const days = WEEKDAYS.flatMap((day): DayGroup[] => {
    const sessions = byDay.get(day);
    if (!sessions) return [];
    if (!monday) {
      return [
        {
          key: day,
          box: { top: weekdayShort(day), bottom: "" },
          name: weekdayName(day),
          date: null,
          sessions,
        },
      ];
    }
    const iso = weekdayIso(monday, day);
    return [
      {
        key: day,
        box: {
          top: fmt(iso, { day: "numeric" }),
          bottom: fmt(iso, { month: "short" }).toLocaleUpperCase("fr-FR"),
        },
        name: weekdayName(day),
        date: longDate(iso),
        sessions,
      },
    ];
  });
  return [...days, ...loose];
}

// --- Couverture ---------------------------------------------------------------
function coverLead(input: BookInput): string {
  const count = input.weeks.length;
  const first = weekMondayOf(input.startDate, 1);
  const last = weekMondayOf(input.startDate, count);
  const span =
    first && last
      ? `${plural(count, "semaine")}, du ${longDate(first)} au ${yearDate(addDaysIso(last, 6))}.`
      : `${plural(count, "semaine")}.`;
  const filled = input.weeks.filter((week) => week.sessions.some(isWritten));
  const considered = filled.length > 0 ? filled : input.weeks;
  const per =
    input.sessionsPerWeek ??
    Math.max(1, ...input.weeks.map((week) => week.sessions.filter(isWritten).length));
  const suffix = considered.every((week) => week.fixed)
    ? ", jours fixes"
    : considered.every((week) => !week.fixed)
      ? ", à faire dans l'ordre, les jours qui t'arrangent"
      : "";
  const athlete = input.athleteName ? `${input.athleteName} · ` : "";
  return `${athlete}${span} ${plural(per, "séance")} par semaine${suffix}.`;
}

// --- Semaines -----------------------------------------------------------------
type Options = { maxes?: Record<string, number>; vmaKmh?: number };

function bookOptions(input: BookInput): Options {
  const reperes = input.reperes;
  if (!reperes) return {};
  return {
    maxes: Object.fromEntries(reperes.maxes.map((max) => [max.exerciseId, max.kg])),
    ...(reperes.vmaKmh ? { vmaKmh: reperes.vmaKmh } : {}),
  };
}

export function weekHeading(week: BookWeekInput): string {
  return `Semaine ${week.index}${week.name ? ` · ${week.name}` : ""}`;
}

function weekPage(input: BookInput, week: BookWeekInput, options: Options): WeekPage {
  const monday = weekMondayOf(input.startDate, week.index);
  const groups = dayGroups(week, monday);
  const count = groups.reduce((sum, group) => sum + group.sessions.length, 0);
  const restLine =
    count === 0
      ? null
      : week.fixed
        ? groups.length < 7
          ? "Les autres jours : repos."
          : null
        : `${plural(count, "séance")} à faire dans l'ordre, les jours qui t'arrangent.`;
  return {
    kind: "week",
    anchor: `week-${week.index}`,
    number: 0,
    caption: `Semaine ${week.index}`,
    week: week.index,
    heading: weekHeading(week),
    sub: [weekRange(monday), week.light ? "semaine allégée" : ""].filter(Boolean).join(" · "),
    restLine,
    days: groups.map(({ sessions, ...group }) => ({
      ...group,
      sessions: sessions.map((session) => ({
        ...bookSession(session, { ...options, showMoment: sessions.length > 1 }),
        link: null,
      })),
    })),
    empty: count === 0,
    continued: false,
  };
}

// A4 : une semaine trop chargée continue sur « Semaine N (suite) » (book-layout.ts).
function a4Sheets(page: WeekPage): WeekPage[] {
  if (page.empty) return [page];
  return splitDays(page.days).map((days, i) =>
    i === 0
      ? { ...page, days }
      : {
          ...page,
          anchor: `${page.anchor}-${i + 1}`,
          caption: `Semaine ${page.week} (suite)`,
          heading: `Semaine ${page.week} (suite)`,
          restLine: null,
          days,
          continued: true,
        },
  );
}

// Les fiches allumées, rangées en pages : une par page au téléphone ; en A4, deux côte à côte par
// feuille, les Repères sur la leur.
function fichePages(fiches: BookFiche[], format: BookFormat): (FichePage | FichesPage)[] {
  const one = (fiche: BookFiche): FichePage => ({
    kind: "fiche",
    anchor: fiche.anchor,
    number: 0,
    caption: fiche.title,
    fiche,
  });
  if (format === "phone") return fiches.map(one);
  const paired = fiches.filter((fiche) => fiche.kind !== "reperes");
  const pages: (FichePage | FichesPage)[] = [];
  for (let i = 0; i < paired.length; i += 2) {
    const pair = paired.slice(i, i + 2);
    pages.push(
      pair.length === 1
        ? one(pair[0]!)
        : {
            kind: "fiches",
            anchor: pair[0]!.anchor,
            anchors: pair.map((fiche) => fiche.anchor),
            number: 0,
            caption: "Fiches",
            fiches: pair,
          },
    );
  }
  const reperes = fiches.find((fiche) => fiche.kind === "reperes");
  if (reperes) pages.push(one(reperes));
  return pages;
}

const LINK_LEADS: Record<"force" | "hyrox", string> = {
  force: "Charges semaine par semaine",
  hyrox: "Stations et charges",
};

// --- Le livre ---------------------------------------------------------------
const safe = (text: string) => text.replace(/[/\\]/g, "-");

export function bookFileName(input: BookInput, format: BookFormat): string {
  const size = format === "phone" ? "téléphone" : "A4";
  if (input.version === null) return safe(`Aperçu - ${input.title} - ${size}.pdf`);
  const athlete = input.athleteName ? ` - ${input.athleteName}` : "";
  return safe(`Programme - ${input.title}${athlete} - v${input.version} - ${size}.pdf`);
}

export function pdfBook(input: BookInput, format: BookFormat): PdfBook {
  const options = bookOptions(input);
  const weekPages = input.weeks.map((week) => weekPage(input, week, options));
  const sheets = format === "a4" ? weekPages.flatMap(a4Sheets) : weekPages;
  const fiches = activeFiches(input).map((meta) => ficheContent(meta, input, format));
  const cover: CoverPage = {
    kind: "cover",
    anchor: "toc",
    number: 0,
    caption: "Sommaire",
    title: input.title,
    lead: coverLead(input),
    weeks: [],
    fiches: [],
  };
  const pages: BookPage[] = [cover, ...sheets, ...fichePages(fiches, format)].map((page, i) => ({
    ...page,
    number: i + 1,
  }));

  // Les numéros de page, une fois les feuilles rangées : sommaire et renvois vers les fiches.
  const pageOf = new Map<string, number>();
  for (const page of pages) {
    const anchors = page.kind === "fiches" ? page.anchors : [page.anchor];
    for (const anchor of anchors) if (!pageOf.has(anchor)) pageOf.set(anchor, page.number);
  }
  const byKey = new Map(fiches.map((fiche) => [fiche.key, fiche]));
  const linked = pages.map((page): BookPage => {
    if (page.kind !== "week") return page;
    return {
      ...page,
      days: page.days.map((day) => ({
        ...day,
        sessions: day.sessions.map((entry) => {
          const source = findSession(input, entry.key);
          const key = source ? ficheKeyOf(source.content, source.title) : null;
          const fiche = key ? byKey.get(key) : undefined;
          if (!fiche || (fiche.kind !== "force" && fiche.kind !== "hyrox")) return entry;
          return {
            ...entry,
            link: {
              text: `→ ${LINK_LEADS[fiche.kind]} dans la fiche ${quoted(fiche.title)}, p.${NBSP}${pageOf.get(fiche.anchor) ?? 0}`,
              anchor: fiche.anchor,
            },
          };
        }),
      })),
    };
  });
  const first = linked[0] as CoverPage;
  first.weeks = input.weeks.map((week) => {
    const anchor = `week-${week.index}`;
    return {
      title: `Semaine ${week.index}`,
      sub: week.name ?? weekRange(weekMondayOf(input.startDate, week.index)),
      anchor,
      page: pageOf.get(anchor) ?? 0,
      tone: null,
    };
  });
  first.fiches = fiches.map((fiche) => ({
    title: fiche.title,
    sub: fiche.sub,
    anchor: fiche.anchor,
    page: pageOf.get(fiche.anchor) ?? 0,
    tone: fiche.tone,
  }));
  return {
    documentTitle: input.title,
    fileName: bookFileName(input, format),
    header: { left: input.title, right: input.athleteName ?? NO_ATHLETE },
    pages: linked,
  };
}

function findSession(input: BookInput, key: string): BookSessionInput | undefined {
  for (const week of input.weeks) {
    const found = week.sessions.find((session) => session.key === key);
    if (found) return found;
  }
  return undefined;
}
