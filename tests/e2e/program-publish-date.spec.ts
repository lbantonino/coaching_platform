import { spawnSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

// Tranche 7 : « À partir du lundi … » dans la fenêtre « Publier » (maquette v18). Un sportif et un
// brouillon jamais publié, posés en SQL et marqués « <projet>-<horodatage> » (nettoyés en fin de suite
// par scripts/clean-test-data.sql, et ici à la fin du test).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const COACH = "a0000000-0000-4000-8000-00000000000a";
// « Force · bloc 2 » de la démo : un brouillon jamais publié, sans contrôle bloquant.
const SOURCE = "f1000000-0000-4000-8000-000000000021";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

function sql(query: string): string {
  const result = spawnSync(
    "docker",
    ["exec", "-i", "supabase_db_coaching-platform", "psql", "-U", "postgres", "-tA", "-q"],
    { input: query, encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

// Un sportif neuf (aucun programme publié : pas de chevauchement) et une copie du brouillon source.
function draftWithAthlete(suffix: string): { athleteId: string; programId: string } {
  const athleteId = sql(`
    insert into public.athlete_profiles (organization_id, first_name, last_name, created_by)
    values ('${ORG}', 'Date', '${suffix}', '${COACH}') returning id;
  `);
  const title = `Publier à date ${suffix}`;
  const programId = sql(`
    with source as (
      select d.draft_json from public.program_drafts d where d.program_id = '${SOURCE}'
    ), program as (
      insert into public.programs (organization_id, athlete_id, title, discipline, start_date, weeks_count, created_by)
      select '${ORG}', '${athleteId}', '${title}', 'strength', (source.draft_json->>'startDate')::date,
        jsonb_array_length(source.draft_json->'weeks'), '${COACH}'
      from source
      returning id
    )
    insert into public.program_drafts (program_id, organization_id, revision, draft_json)
    select program.id, '${ORG}', 1, jsonb_set(source.draft_json, '{title}', to_jsonb('${title}'::text))
    from program, source
    returning program_id;
  `);
  return { athleteId, programId };
}

test("Publier : le lundi choisi dans la fenêtre devient le début du programme", async ({
  page,
}, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}`;
  const { athleteId, programId } = draftWithAthlete(suffix);
  try {
    await login(page);
    await page.goto(`/coach/o/${ORG}/programmes/${programId}`);
    await expect(page.getByRole("region", { name: "Semaine 1", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Publier" }).filter({ visible: true }).first().click();
    const sheet = page.getByRole("dialog", { name: /^Publier le programme/ });
    await expect(sheet.getByRole("heading", { name: "Publier le programme ?" })).toBeVisible();

    // La date du brouillon d'abord (le lundi 18 janvier 2027), puis les lundis dès cette semaine.
    const start = sheet.getByRole("combobox", { name: "Date de début" });
    await expect(start).toHaveValue("2027-01-18");
    await expect(start.locator("option").first()).toHaveText(/^lundi \d+ \S+/);
    const second = await start.locator("option").nth(1).getAttribute("value");
    expect(second).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${second}T00:00:00Z`).getUTCDay()).toBe(1);
    await start.selectOption(second ?? "");
    await expect(start).toHaveValue(second ?? "");

    await sheet.getByRole("button", { name: "Publier la version 1" }).click();
    await expect
      .poll(() =>
        sql(`select status || '|' || start_date from public.programs where id = '${programId}';`),
      )
      .toBe(`published|${second}`);
    expect(
      sql(
        `select snapshot_json->>'startDate' from public.program_publications where program_id = '${programId}' order by number desc limit 1;`,
      ),
    ).toBe(second);
  } finally {
    sql(`delete from public.athlete_profiles where id = '${athleteId}';`);
  }
});

// Q1 du 10/12 : « Annuler » ne change rien. Un autre lundi choisi dans la fenêtre, puis « Annuler » :
// le brouillon garde la date d'avant.
test("Publier : « Annuler » remet la date de début d'avant", async ({ page }, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}-annuler`;
  const { athleteId, programId } = draftWithAthlete(suffix);
  try {
    await login(page);
    await page.goto(`/coach/o/${ORG}/programmes/${programId}`);
    await expect(page.getByRole("region", { name: "Semaine 1", exact: true })).toBeVisible();
    const open = () =>
      page.getByRole("button", { name: "Publier" }).filter({ visible: true }).first().click();
    await open();
    const sheet = page.getByRole("dialog", { name: /^Publier le programme/ });
    const start = sheet.getByRole("combobox", { name: "Date de début" });
    await expect(start).toHaveValue("2027-01-18");
    const second = await start.locator("option").nth(1).getAttribute("value");
    await start.selectOption(second ?? "");
    await expect(start).toHaveValue(second ?? "");
    await sheet.getByRole("button", { name: "Annuler" }).click();
    await expect(sheet).toBeHidden();

    await open();
    await expect(start).toHaveValue("2027-01-18");
    await sheet.getByRole("button", { name: "Annuler" }).click();
    await expect
      .poll(() =>
        sql(
          `select draft_json->>'startDate' from public.program_drafts where program_id = '${programId}';`,
        ),
      )
      .toBe("2027-01-18");
  } finally {
    sql(`delete from public.athlete_profiles where id = '${athleteId}';`);
  }
});

// Relecture finale du lot 1 (M4, regradé) : « Voir » mène au problème que la date choisie a pu créer
// (chevauchement, rendez-vous du coach hors de sa semaine) ; la date reste donc celle choisie.
test("Publier : « Voir » garde la date choisie dans la fenêtre", async ({ page }, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}-voir`;
  const { athleteId, programId } = draftWithAthlete(suffix);
  // La semaine 2 vidée : « Semaine 2 sans séance. », avec son « Voir ».
  sql(`
    update public.program_drafts
    set draft_json = jsonb_set(draft_json, '{weeks,1,sessions}', '[]'::jsonb)
    where program_id = '${programId}';
  `);
  try {
    await login(page);
    await page.goto(`/coach/o/${ORG}/programmes/${programId}`);
    await expect(page.getByRole("region", { name: "Semaine 1", exact: true })).toBeVisible();
    const open = () =>
      page.getByRole("button", { name: "Publier" }).filter({ visible: true }).first().click();
    await open();
    const sheet = page.getByRole("dialog", { name: /^Publier le programme/ });
    const start = sheet.getByRole("combobox", { name: "Date de début" });
    await expect(start).toHaveValue("2027-01-18");
    const second = (await start.locator("option").nth(1).getAttribute("value")) ?? "";
    await start.selectOption(second);
    await sheet.getByRole("button", { name: "Voir" }).first().click();
    await expect(sheet).toBeHidden();
    await expect
      .poll(() =>
        sql(
          `select draft_json->>'startDate' from public.program_drafts where program_id = '${programId}';`,
        ),
      )
      .toBe(second);
    await open();
    await expect(start).toHaveValue(second);
  } finally {
    sql(`delete from public.athlete_profiles where id = '${athleteId}';`);
  }
});
