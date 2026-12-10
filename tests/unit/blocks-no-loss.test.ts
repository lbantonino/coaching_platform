import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { GENERATED_TEMPLATES } from "../../scripts/modeles-coory/modeles";
import { blocksOfSession, readStoredSession } from "@/domain/training/blocks/from-v2";
import { blocksContentSchema, type SessionContentV3 } from "@/domain/training/blocks/schema";
import { appPaces } from "@/domain/training/pace-text";
import type { SessionBody } from "@/domain/training/session-v2";

import { hyroxSession, runningSession, strengthSession } from "./fixtures/program-v2";
import { hyrox, running, strength } from "./pdf-fixtures";

// Garde-fou de la conversion v1/v2 -> blocs : chaque nombre et chaque texte de la séance d'origine
// doit se retrouver dans les blocs. Un manque est un cas réel que from-v2.ts ne couvre pas : on
// corrige la conversion, jamais l'empreinte.

// Noms de cas, renommés par la conversion (« run » devient « work », « for_time » « fortime »…).
const SKIP = new Set([
  "id",
  "key",
  "kind",
  "t",
  "type",
  "role",
  "format",
  "discipline",
  "machine",
  "loadSource",
  "schemaVersion",
  // Charges du bloc Hyrox (coach / officielles) : chaque station garde la sienne dans `load`.
  "loads",
  // Résumé écrit à la main des cartes v1 (« 10 min échauffement ») : redit le titre et les lignes.
  "short",
]);

type Print = { numbers: number[]; texts: string[] };

function walk(value: unknown, print: Print, skip: Set<string>): void {
  if (typeof value === "number") print.numbers.push(value);
  else if (typeof value === "string") print.texts.push(value);
  else if (Array.isArray(value)) value.forEach((item) => walk(item, print, skip));
  else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) if (!skip.has(key)) walk(item, print, skip);
  }
}

// Ce que la conversion doit garder : le contenu, l'objectif et le conseil. Le reste de l'enveloppe
// (titre, type, durée, jour…) reste dans les champs de ReadSession, pas dans les blocs.
function source(raw: Record<string, unknown>): Print {
  const print: Print = { numbers: [], texts: [] };
  const kept =
    "steps" in raw ? ["steps", "objective", "coachTips"] : ["content", "objective", "coachTip"];
  for (const key of kept) walk(raw[key], print, SKIP);
  return print;
}

function target(content: SessionContentV3): Print {
  const print: Print = { numbers: [], texts: [] };
  walk(content, print, new Set());
  for (const text of print.texts) {
    for (const match of text.matchAll(/\d+(?:,\d+)?/g)) {
      print.numbers.push(Number(match[0].replace(",", ".")));
    }
  }
  return print;
}

function missing(raw: Record<string, unknown>, content: SessionContentV3): string[] {
  const before = source(raw);
  const after = target(content);
  const pool = [...after.numbers];
  const lost: string[] = [];
  for (const number of before.numbers) {
    const at = pool.indexOf(number);
    if (at === -1) lost.push(`nombre ${number}`);
    else pool.splice(at, 1);
  }
  // Une allure ancienne (« @6:15 min/km ») se garde réécrite à la règle du 16/11 (« 6:15 /km »).
  for (const text of before.texts) {
    const kept = (candidate: string) =>
      candidate.includes(text) || candidate.includes(appPaces(text));
    if (!after.texts.some(kept)) lost.push(`texte « ${text} »`);
  }
  return lost;
}

function expectNoLoss(raw: Record<string, unknown>, content: SessionContentV3) {
  const label = String(raw.title ?? "?");
  expect(missing(raw, content), label).toEqual([]);
  expect(blocksContentSchema.safeParse(content).error, label).toBeUndefined();
}

function checkStored(raw: Record<string, unknown>) {
  const read = readStoredSession(raw);
  expect(read, JSON.stringify(raw).slice(0, 120)).not.toBeNull();
  expectNoLoss(raw, read!.content);
}

function checkDraft(raw: Record<string, unknown>) {
  expectNoLoss(
    raw,
    blocksOfSession(raw as Pick<SessionBody, "content" | "objective" | "coachTip">),
  );
}

// --- Séances trouvées dans un fichier SQL -----------------------------------
type Found = {
  v1: Record<string, unknown>[];
  v2: Record<string, unknown>[];
  drafts: Record<string, unknown>[];
  // Séances déjà en blocs (les modèles Coory depuis la tranche 5).
  blocks: Record<string, unknown>[];
};

function dollarQuoted(text: string): string[] {
  return [...text.matchAll(/\$(\w+)\$([\s\S]*?)\$\1\$/g)].flatMap((match) => [
    match[2],
    ...dollarQuoted(match[2]),
  ]);
}

function sessionsInSql(path: string): Found {
  const sql = readFileSync(join(process.cwd(), path), "utf8");
  const found: Found = { v1: [], v2: [], drafts: [], blocks: [] };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (typeof value !== "object" || value === null) return;
    const object = value as Record<string, unknown>;
    const content = object.content as Record<string, unknown> | undefined;
    if (Array.isArray(object.steps) && "discipline" in object) return void found.v1.push(object);
    if (typeof object.sessionType === "string" && content?.format === "blocks") {
      return void found.blocks.push(object);
    }
    if (typeof object.sessionType === "string" && content && "discipline" in content) {
      return void (object.schemaVersion === 2 ? found.v2 : found.drafts).push(object);
    }
    Object.values(object).forEach(visit);
  };
  const literals = [
    ...[...sql.matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1].replaceAll("''", "'")),
    // $plan${…}$plan$ (compte de démo), y compris à l'intérieur d'un corps de fonction $demo$ … $demo$.
    ...dollarQuoted(sql),
  ];
  for (const literal of literals) {
    if (!literal.startsWith("{") && !literal.startsWith("[")) continue;
    try {
      visit(JSON.parse(literal));
    } catch {
      // Pas du JSON : un autre littéral.
    }
  }
  return found;
}

function checkSql(path: string): Found {
  const found = sessionsInSql(path);
  for (const raw of [...found.v1, ...found.v2]) checkStored(raw);
  for (const raw of found.drafts) checkDraft(raw);
  return found;
}

const EXERCISE_ID = "3f1e2d4c-5b6a-4c7d-8e9f-0a1b2c3d4e5f";

describe("aucune perte à la conversion en blocs", () => {
  it("fabriques de test", () => {
    for (const draft of [runningSession(), strengthSession(EXERCISE_ID), hyroxSession()]) {
      checkDraft(draft as unknown as Record<string, unknown>);
    }
    for (const published of [running(50), strength(80), hyrox(3)]) {
      checkStored(published as unknown as Record<string, unknown>);
    }
  });

  it("modèles Coory générés", () => {
    const sessions = GENERATED_TEMPLATES.flatMap((template) =>
      template.plan.weeks.flatMap((week) => week.sessions),
    );
    expect(sessions.length).toBeGreaterThan(100);
    for (const session of sessions) checkDraft(session as unknown as Record<string, unknown>);
  });

  // Tranche 5 : les modèles Coory sont en blocs (conversion par blocksOfSession, vérifiée sans perte
  // par ce test sur le fichier v2 jusqu'au commit 40ac515). Il n'y reste aucune séance v2.
  it("modèles Coory en base : toutes les séances sont en blocs, et se lisent", () => {
    const found = checkSql("supabase/content/modeles_coory.sql");
    expect(found.v1.length + found.v2.length + found.drafts.length).toBe(0);
    expect(found.blocks.length).toBeGreaterThan(100);
    for (const session of found.blocks)
      expect(blocksContentSchema.safeParse(session.content).error).toBeUndefined();
  });

  it("graine : toutes les séances se lisent, sans perte", () => {
    const found = checkSql("supabase/seed.sql");
    expect(found.v1.length).toBeGreaterThan(0);
    expect(found.v2.length + found.drafts.length).toBeGreaterThan(0);
  });

  it("compte de démo : toutes les séances se lisent, sans perte", () => {
    const found = checkSql("supabase/migrations/20261114150000_compte_demo.sql");
    expect(found.v1.length + found.v2.length + found.drafts.length).toBeGreaterThan(0);
  });
});
