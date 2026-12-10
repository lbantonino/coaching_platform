import { spawnSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

import { catchWindowOpen, menuEntry, startProgram } from "./helpers";

// « Aperçu du PDF » et « Fiches du PDF » dans l'éditeur (tranche 6, tâche 7) : l'aperçu d'un brouillon
// (téléphone ou A4), les fiches à interrupteurs enregistrées dans le brouillon, une fiche du coach
// gardée dans « Mes fiches » puis reprise dans un autre programme ; l'aperçu d'un modèle Coory (sans
// fiches) ; le PDF publié en deux formats. Les programmes et la fiche de test portent le marqueur du
// projet et de l'heure (nettoyés par scripts/clean-test-data.sql).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const COACH = "a0000000-0000-4000-8000-00000000000a";
const SOURCE = "f1000000-0000-4000-8000-000000000021";
const COORY_TEN_K = "7a000000-0000-4000-8000-000000000002";
const LEA = "da000000-0000-4000-8000-000000000015";
// Programme publié d'Inès (démo) : « Prépa Hyrox Bruxelles · bloc 1 ».
const INES = "da000000-0000-4000-8000-000000000003";
const HYROX = "f1000000-0000-4000-8000-000000000001";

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

// Un brouillon sans sportif, copié du brouillon « Force · bloc 2 » de la démo.
function draftProgram(title: string): string {
  const quoted = title.replace(/'/g, "''");
  return sql(`
    with source as (
      select d.draft_json from public.program_drafts d where d.program_id = '${SOURCE}'
    ), program as (
      insert into public.programs (organization_id, athlete_id, title, discipline, start_date, weeks_count, created_by)
      select '${ORG}', null, '${quoted}', 'strength', (source.draft_json->>'startDate')::date,
        jsonb_array_length(source.draft_json->'weeks'), '${COACH}'
      from source
      returning id
    )
    insert into public.program_drafts (program_id, organization_id, revision, draft_json)
    select program.id, '${ORG}', 1,
      jsonb_set(source.draft_json - 'fiches', '{title}', to_jsonb('${quoted}'::text))
    from program, source
    returning program_id;
  `);
}

const visible = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();

async function openPreview(page: Page) {
  await visible(page, "Aperçu du PDF").click();
  const dialog = page.getByRole("dialog", { name: "Aperçu du PDF" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("aperçu du brouillon, fiches à interrupteurs et « Mes fiches » d'un programme à l'autre", async ({
  page,
}, testInfo) => {
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  const first = draftProgram(`Aperçu A ${stamp}`);
  const second = draftProgram(`Aperçu B ${stamp}`);
  const ficheTitle = `Avant chaque séance ${stamp}`;
  const phone = testInfo.project.name === "telephone";
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/${first}`);

  // L'aperçu : téléphone par défaut, puis A4.
  const preview = await openPreview(page);
  const target = phone
    ? preview.getByRole("link", { name: "Ouvrir l'aperçu" })
    : preview.locator("iframe");
  const source = phone ? "href" : "src";
  await expect(preview.getByRole("button", { name: "Téléphone" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(target).toHaveAttribute(source, new RegExp(`/programmes/${first}/apercu-pdf`));
  await preview.getByRole("button", { name: "A4" }).click();
  await expect(preview.getByRole("button", { name: "A4" })).toHaveAttribute("aria-pressed", "true");
  await expect(target).toHaveAttribute(source, /format=a4/);
  await expect(preview).toContainText("A4 à imprimer");

  // « Fiches » : couper « Repères », enregistré dans le brouillon.
  await preview.getByRole("button", { name: /^Fiches/ }).click();
  const fiches = page.getByRole("dialog", { name: "Fiches du PDF" });
  await expect(fiches).toBeVisible();
  const reperes = fiches.getByRole("switch", { name: "« Repères » dans le PDF" });
  await expect(reperes).toBeChecked();
  await reperes.click();
  await expect(reperes).not.toBeChecked();
  await expect
    .poll(() =>
      sql(
        `select draft_json->'fiches'->'off' from public.program_drafts where program_id = '${first}';`,
      ),
    )
    .toContain("reperes");

  // Une fiche du coach, gardée dans « Mes fiches ».
  await fiches.getByRole("button", { name: "Ajouter une fiche" }).click();
  const fiche = page.getByRole("dialog", { name: "Nouvelle fiche" });
  await fiche.getByRole("button", { name: "Ajouter au PDF" }).click();
  await expect(page.getByText("Écris un titre ou un texte.")).toBeVisible();
  await fiche.getByLabel("Titre").fill(ficheTitle);
  await fiche.getByLabel("Texte").fill("- Boire 500 ml\n- Dix minutes de mobilité");
  await expect(
    fiche.getByRole("checkbox", { name: "Garder dans « Mes fiches » pour d'autres programmes" }),
  ).toBeChecked();
  await fiche.getByRole("button", { name: "Ajouter au PDF" }).click();
  await expect(page.getByText(/^Fiche ajoutée au PDF, p\. \d+\.$/)).toBeVisible();
  await expect(fiches.getByRole("switch", { name: `« ${ficheTitle} » dans le PDF` })).toBeChecked();
  await expect
    .poll(() => sql(`select count(*) from public.saved_fiches where title = '${ficheTitle}';`))
    .toBe("1");
  await expect
    .poll(() =>
      sql(
        `select draft_json->'fiches'->'mine' from public.program_drafts where program_id = '${first}';`,
      ),
    )
    .toContain(ficheTitle);

  // Dans un autre programme : « Mes fiches enregistrées » la propose.
  await page.goto(`/coach/o/${ORG}/programmes/${second}`);
  const other = await openPreview(page);
  await other.getByRole("button", { name: /^Fiches/ }).click();
  const otherFiches = page.getByRole("dialog", { name: "Fiches du PDF" });
  await expect(otherFiches.getByText("Mes fiches enregistrées")).toBeVisible();
  await otherFiches.getByRole("button", { name: new RegExp(ficheTitle) }).click();
  await expect(page.getByText(/^Fiche ajoutée au PDF/)).toBeVisible();
  await expect(
    otherFiches.getByRole("switch", { name: `« ${ficheTitle} » dans le PDF` }),
  ).toBeChecked();
  await expect
    .poll(() =>
      sql(
        `select draft_json->'fiches'->'mine' from public.program_drafts where program_id = '${second}';`,
      ),
    )
    .toContain(ficheTitle);
});

test("l'aperçu d'un modèle Coory n'a pas de fiches à régler", async ({ page }, testInfo) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/modeles/${COORY_TEN_K}`);
  const preview = await openPreview(page);
  const target =
    testInfo.project.name === "telephone"
      ? preview.getByRole("link", { name: "Ouvrir l'aperçu" })
      : preview.locator("iframe");
  await expect(target).toHaveAttribute(
    testInfo.project.name === "telephone" ? "href" : "src",
    new RegExp(`/modeles/${COORY_TEN_K}/apercu-pdf`),
  );
  await expect(preview.getByRole("button", { name: /^Fiches/ })).toHaveCount(0);
});

test("le PDF publié se choisit au format téléphone ou A4 à imprimer", async ({ page }) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/sportifs/${LEA}?onglet=agenda&semaine=1`);
  const opened = await catchWindowOpen(page);
  await visible(page, "PDF du programme").click();
  await menuEntry(page, "A4 à imprimer").click();
  await expect.poll(opened).toHaveLength(1);
  expect((await opened())[0]).toMatch(
    /\/programmes\/[0-9a-f-]+\/pdf\?format=a4(#nameddest=week-\d+)?$/,
  );
  await visible(page, "PDF du programme").click();
  await expect(menuEntry(page, "Téléphone")).toBeVisible();
});

// Relecture finale de la tranche 6 (I3) : « Utiliser » un modèle garde ses fiches du PDF.
test("un programme parti d'un modèle garde ses fiches du PDF", async ({ page }, testInfo) => {
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  const template = sql(`
    insert into public.program_templates
      (organization_id, origin, title, discipline, weeks_count, sessions_per_week, schema_version, content_json, created_by)
    select '${ORG}', 'coach', 'Modèle fiches ${stamp}', discipline, weeks_count, sessions_per_week, schema_version,
      jsonb_set(content_json, '{fiches}', '{"off":["reperes"],"mine":[{"id":"f1","title":"Avant chaque séance ${stamp}","text":"- Boire","on":true}]}'::jsonb),
      '${COACH}'
    from public.program_templates where id = '${COORY_TEN_K}'
    returning id;
  `);
  await login(page);
  const program = await startProgram(page, { template });
  await expect
    .poll(() =>
      sql(
        `select draft_json->'fiches' from public.program_drafts where program_id = '${program}';`,
      ),
    )
    .toContain(`Avant chaque séance ${stamp}`);
  expect(
    sql(
      `select draft_json->'fiches'->'off' from public.program_drafts where program_id = '${program}';`,
    ),
  ).toContain("reperes");
  sql(`update public.programs set title = 'Fiches ${stamp}' where id = '${program}';`);
});

// 10/12 (point 8) : la carte du programme porte « Fiche du sportif », « Aperçu du PDF » et « ⋯ » ;
// « Télécharger » vit dans l'aperçu (la version publiée, au format choisi ; désactivé avant la
// publication) ; plus de bouton d'aperçu dans l'en-tête ni dans la barre du téléphone.
test("la carte : Fiche du sportif, Aperçu du PDF, ⋯ ; « Télécharger » dans l'aperçu", async ({
  page,
}, testInfo) => {
  const draft = draftProgram(`Télécharger ${testInfo.project.name}-${Date.now()}`);
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/${draft}`);
  // Un seul « Aperçu du PDF » à l'écran : celui de la carte.
  await expect(
    page.getByRole("button", { name: "Aperçu du PDF", exact: true }).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Plus d'actions sur le programme" }).filter({ visible: true }),
  ).toHaveCount(1);
  // Sans sportif, pas de fiche à ouvrir.
  await expect(
    page.getByRole("link", { name: "Fiche du sportif" }).filter({ visible: true }),
  ).toHaveCount(0);
  let preview = await openPreview(page);
  await expect(preview.getByRole("button", { name: "Télécharger" })).toBeDisabled();
  await expect(preview).toContainText("Publie le programme pour télécharger le PDF.");

  // Publié : « Télécharger » donne la version publiée, au format choisi.
  await page.goto(`/coach/o/${ORG}/programmes/${HYROX}`);
  preview = await openPreview(page);
  const download = preview.getByRole("link", { name: "Télécharger" });
  await expect(download).toHaveAttribute(
    "href",
    new RegExp(`/programmes/${HYROX}/pdf\\?telecharger$`),
  );
  await preview.getByRole("button", { name: "A4" }).click();
  await expect(download).toHaveAttribute("href", /\/pdf\?format=a4&telecharger$/);
  await preview.getByRole("button", { name: "Fermer" }).click();
  // « Fiche du sportif » : la fiche, sur sa vue d'ensemble.
  await page.getByRole("link", { name: "Fiche du sportif" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/sportifs/${INES}$`));
});
