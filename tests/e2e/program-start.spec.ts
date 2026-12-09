import { spawnSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

// Tranche 5 « Création et modèles » : un programme peut attendre son sportif jusqu'à la publication.
// Les programmes de test portent le marqueur du projet et de l'heure dans leur titre (nettoyés en fin
// de suite par scripts/clean-test-data.sql).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const COACH = "a0000000-0000-4000-8000-00000000000a";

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

// Un brouillon sans sportif, posé en SQL : le brouillon d'un programme de la démo, renommé, en
// discipline « other ».
function programWithoutAthlete(title: string): string {
  const quoted = title.replace(/'/g, "''");
  return sql(`
    with source as (
      select d.draft_json from public.program_drafts d where d.organization_id = '${ORG}'
      order by d.updated_at limit 1
    ), program as (
      insert into public.programs (organization_id, athlete_id, title, discipline, start_date, weeks_count, created_by)
      select '${ORG}', null, '${quoted}', 'other', (source.draft_json->>'startDate')::date,
        jsonb_array_length(source.draft_json->'weeks'), '${COACH}'
      from source
      returning id
    )
    insert into public.program_drafts (program_id, organization_id, revision, draft_json)
    select program.id, '${ORG}', 1,
      jsonb_set(jsonb_set(source.draft_json, '{title}', to_jsonb('${quoted}'::text)), '{discipline}', '"other"')
    from program, source
    returning program_id;
  `);
}

test("un programme sans sportif s'ouvre et s'affiche « Sans sportif »", async ({
  page,
}, testInfo) => {
  const title = `Sans sportif ${testInfo.project.name}-${Date.now()}`;
  const id = programWithoutAthlete(title);
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes`);
  const card = page.locator("article").filter({ hasText: title });
  await expect(card).toContainText("Sans sportif");
  await card.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(new RegExp(`/programmes/${id}$`));
  await expect(page.getByRole("region", { name: "Semaine 1", exact: true })).toBeVisible();
});
