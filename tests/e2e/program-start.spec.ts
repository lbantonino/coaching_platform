import { spawnSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

import { fillAthleteName, goToCoachSection, renameProgram, startProgram } from "./helpers";

// Tranche 5 « Création et modèles » : un programme peut attendre son sportif jusqu'à la publication.
// Les programmes de test portent le marqueur du projet et de l'heure dans leur titre (nettoyés en fin
// de suite par scripts/clean-test-data.sql).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const TEN_K = "7a000000-0000-4000-8000-000000000002";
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

// Revue de la tranche 5 (I5) : une page blanche garde « other » (automatique) dans son brouillon après
// un enregistrement, pour que sa discipline suive encore ses séances après un rechargement ; la
// colonne (listes, cartes) reçoit la discipline calculée (ici : hybride, la source mêle les sports).
test("page blanche : le brouillon reste « automatique », la liste lit la discipline calculée", async ({
  page,
}, testInfo) => {
  const title = `Automatique ${testInfo.project.name}-${Date.now()}`;
  const id = programWithoutAthlete(title);
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/${id}`);
  await expect(page.getByRole("region", { name: "Semaine 1", exact: true })).toBeVisible();
  await renameProgram(page, `${title} bis`);
  await expect
    .poll(() =>
      sql(
        `select d.draft_json->>'title' || '|' || (d.draft_json->>'discipline') || '|' || p.discipline
         from public.program_drafts d join public.programs p on p.id = d.program_id
         where p.id = '${id}';`,
      ),
    )
    .toBe(`${title} bis|other|hybrid`);
});

// L'écran Départ (maquette v18) : tout est facultatif ; « Commencer » ouvre l'éditeur.
test("Départ : page blanche, 3 séances, 4 semaines, Commencer", async ({ page }, testInfo) => {
  const title = `Départ ${testInfo.project.name}-${Date.now()}`;
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/nouveau`);
  await expect(page.getByRole("heading", { name: "Nouveau programme", level: 2 })).toBeVisible();
  await expect(
    page.getByText("Tout est facultatif : tu pourras tout changer en écrivant."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Page blanche/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: /^Séances dans l'ordre/ }).click();
  await page.getByRole("button", { name: "3", exact: true }).click();
  await expect(page.getByRole("button", { name: "3", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Nombre de semaines : 8 par défaut, ramené à 4.
  const weeks = page.getByRole("textbox", { name: "Nombre de semaines" });
  await expect(weeks).toHaveValue("8 semaines");
  for (let i = 0; i < 4; i += 1) {
    await page.getByRole("button", { name: "Une semaine de moins" }).click();
  }
  await expect(weeks).toHaveValue("4 semaines");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").pop() ?? "";

  // L'éditeur : 4 semaines ; la semaine 1 a 3 cases « Séance vide ».
  await expect(page.locator("[data-week]").filter({ visible: true })).toHaveCount(4);
  const week1 = page.getByRole("region", { name: "Semaine 1", exact: true });
  await expect(
    week1
      .locator("[data-session-key]")
      .filter({ visible: true })
      .filter({ hasText: "Séance vide" }),
  ).toHaveCount(3);

  // Renommé pour le nettoyage, il est « Sans sportif » sur la page Programmes.
  sql(`update public.programs set title = '${title}' where id = '${id}';`);
  await page.goto(`/coach/o/${ORG}/programmes`);
  await expect(page.locator("article").filter({ hasText: title })).toContainText("Sans sportif");
});

test("Départ depuis la fiche d'un sportif : le programme est à lui", async ({ page }, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}`;
  const athlete = `Noa ${suffix}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, athlete);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: athlete, level: 1 })).toBeVisible();
  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";

  await page.goto(`/coach/o/${ORG}/programmes/nouveau?sportif=${athleteId}`);
  await expect(page.getByText("Pour Noa", { exact: false }).first()).toBeVisible();
  const id = await startProgram(page, { athleteId, title: `Pour Noa ${suffix}` });
  expect(sql(`select athlete_id from public.programs where id = '${id}';`)).toBe(athleteId);
});

test("« Utiliser ce modèle » : le Départ a le modèle choisi", async ({ page }, testInfo) => {
  const title = `Modèle ${testInfo.project.name}-${Date.now()}`;
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles`);
  await page
    .locator("main article")
    .filter({ hasText: "Préparation 10 km" })
    .getByRole("link", { name: "Utiliser ce modèle" })
    .and(page.locator(`[href*="modele=${TEN_K}"]`))
    .click();
  await expect(page).toHaveURL(new RegExp(`/programmes/nouveau\\?modele=${TEN_K}$`));
  await expect(page.getByRole("button", { name: /Préparation 10 km/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").pop() ?? "";
  sql(`update public.programs set title = '${title}' where id = '${id}';`);
  expect(sql(`select source_template_id from public.programs where id = '${id}';`)).toBe(TEN_K);
});

// « Pour qui ? » (tranche 5, tâche 4) : le sportif se choisit dans l'en-tête, ou au moment de publier.
const THOMAS = "da000000-0000-4000-8000-000000000002";
const LUCAS = "da000000-0000-4000-8000-000000000004";

test("« Publier » sans sportif : « Publier pour qui ? », un nouveau sportif, version 1", async ({
  page,
}, testInfo) => {
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  const title = `Publier ${stamp}`;
  await login(page);
  // Le modèle « Préparation 10 km » : des séances écrites, sans sportif.
  const id = await startProgram(page, { template: TEN_K, title });
  await page
    .getByRole("button", { name: "Publier", exact: true })
    .filter({ visible: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Publier pour qui ?" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Pas de sportif/ })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Enregistrer comme modèle" })).toBeVisible();
  // Nouveau sportif tapé : deux mots = un prénom et un nom (règle du 24/11/2026).
  await sheet.getByRole("searchbox").fill(`Antonino ${stamp}`);
  await expect(
    sheet.getByText(`Prénom : Antonino · Nom : ${stamp}`, { exact: true }),
  ).toBeVisible();
  await sheet.getByRole("button", { name: /^Nouveau sportif « Antonino / }).click();
  const confirm = page.getByRole("dialog", { name: "Publier le programme" });
  await confirm.getByRole("button", { name: "Publier la version 1" }).click();
  await expect(page.getByText("Programme publié (version 1).")).toBeVisible();

  const athleteId = sql(`select athlete_id from public.programs where id = '${id}';`);
  expect(
    sql(
      `select first_name || '|' || last_name from public.athlete_profiles where id = '${athleteId}';`,
    ),
  ).toBe(`Antonino|${stamp}`);
  // La fiche du sportif montre le programme.
  await page.goto(`/coach/o/${ORG}/sportifs/${athleteId}?onglet=programme`);
  await expect(page.getByText(title).filter({ visible: true }).first()).toBeVisible();
  // Publié : le sportif est fixé, plus de « Pour qui ? ».
  await page.goto(`/coach/o/${ORG}/programmes/${id}`);
  await expect(page.getByRole("region", { name: "Semaine 1", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Pour qui \?/ }).filter({ visible: true }),
  ).toHaveCount(0);
});

// B8 : depuis la fiche d'un sportif qui a un programme publié en cours, le nouveau programme commence
// le lundi qui suit sa fin, sans « Les dates chevauchent… » à la publication.
test("Départ pour un sportif déjà suivi : début au premier lundi libre", async ({
  page,
}, testInfo) => {
  await login(page);
  const title = `Lundi libre ${testInfo.project.name}-${Date.now()}`;
  const id = await startProgram(page, { athleteId: LUCAS, title });
  expect(sql(`select start_date from public.programs where id = '${id}';`)).toBe("2027-01-18");
});

test("« Pour qui ? » : un sportif, puis « Pas de sportif »", async ({ page }, testInfo) => {
  const title = `Pour qui ${testInfo.project.name}-${Date.now()}`;
  await login(page);
  const id = await startProgram(page, { title });
  const field = page.getByRole("button", { name: /^Pour qui \?/ }).filter({ visible: true });
  await expect(field).toContainText("facultatif");
  await field.click();
  const sheet = page.getByRole("dialog", { name: "Pour qui ? (facultatif)" });
  await sheet.getByRole("searchbox").fill("Thomas Pee");
  // Ses repères sous son nom (VMA).
  const thomas = sheet.getByRole("button", { name: /^Thomas Peeters/ });
  await expect(thomas).toContainText("VMA");
  // Thomas a un programme publié jusqu'au 17 janvier 2027 : le début glisse au lundi qui suit (B8).
  await thomas.click();
  await expect(
    page.getByText(
      "Les repères sont maintenant ceux de Thomas. Pour ne pas chevaucher son programme publié, le début passe au lundi 18 janvier.",
    ),
  ).toBeVisible();
  await expect(field).toContainText("Thomas Peeters");
  expect(sql(`select athlete_id from public.programs where id = '${id}';`)).toBe(THOMAS);
  await expect
    .poll(() => sql(`select start_date from public.programs where id = '${id}';`))
    .toBe("2027-01-18");

  await field.click();
  await sheet.getByRole("button", { name: /^Pas de sportif/ }).click();
  await expect(page.getByText("Sans sportif : on lit la règle seule.")).toBeVisible();
  await expect(field).toContainText("facultatif");
  expect(
    sql(`select coalesce(athlete_id::text, '') from public.programs where id = '${id}';`),
  ).toBe("");
  await page.goto(`/coach/o/${ORG}/programmes`);
  await expect(page.locator("article").filter({ hasText: title })).toContainText("Sans sportif");
});

test("« Enregistrer comme modèle » depuis « Publier pour qui ? »", async ({ page }, testInfo) => {
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  await login(page);
  await startProgram(page, { template: TEN_K, title: `Programme ${stamp}` });
  await page
    .getByRole("button", { name: "Publier", exact: true })
    .filter({ visible: true })
    .click();
  await page
    .getByRole("dialog", { name: "Publier pour qui ?" })
    .getByRole("button", { name: "Enregistrer comme modèle" })
    .click();
  const save = page.getByRole("dialog", { name: "Enregistrer comme modèle" });
  await save.getByLabel("Nom du modèle").fill(`Modèle ${stamp}`);
  await save.getByRole("button", { name: "Enregistrer le modèle" }).click();
  await expect(
    page.getByText(
      `Modèle « Modèle ${stamp} » enregistré : il est dans Programmes, onglet « Modèles de programme ».`,
    ),
  ).toBeVisible();
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles`);
  await expect(page.locator("main article").filter({ hasText: `Modèle ${stamp}` })).toHaveCount(1);
});

// 10/12 (point 9) : « Partir de » n'a que deux cases. « Un modèle de programme » ouvre la fenêtre des
// modèles (un menu, une recherche, des lignes) ; le choix s'affiche dans la case, avec son rythme, et
// la case rouvre la fenêtre pour en changer.
const INES = "da000000-0000-4000-8000-000000000003";
test("Départ : Page blanche ou un modèle, choisi dans une fenêtre", async ({ page }) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/nouveau`);
  const source = page.getByRole("region", { name: "Partir de" });
  await expect(source.getByRole("button")).toHaveCount(2);
  const blank = source.getByRole("button", { name: /^Page blanche/ });
  const model = source.getByRole("button", { name: /^Un modèle de programme/ });
  await expect(blank).toHaveAttribute("aria-pressed", "true");
  await expect(model).toHaveAttribute("aria-pressed", "false");

  await model.click();
  const picker = page.getByRole("dialog", { name: "Un modèle de programme" });
  await expect(picker).toBeVisible();
  // Sans sportif, le menu n'a pas « Programmes de … ».
  const menu = picker.getByRole("combobox", { name: "Afficher" });
  await expect(menu.locator("option")).toHaveText(["Tous", "Mes modèles", "Modèles Coory"]);
  await menu.selectOption({ label: "Modèles Coory" });
  await expect(picker.getByRole("list").getByRole("button")).toHaveCount(11);
  await picker.getByRole("searchbox", { name: "Rechercher un modèle" }).fill("10 KM");
  const row = picker.getByRole("button", { name: /^Préparation 10 km/ });
  await expect(row).toHaveCount(1);
  await row.click();
  await expect(picker).toBeHidden();
  await expect(model).toHaveAttribute("aria-pressed", "true");
  await expect(model).toContainText("Préparation 10 km");
  await expect(blank).toHaveAttribute("aria-pressed", "false");
  // Le rythme du modèle : 8 semaines de 4 séances.
  await expect(page.getByRole("textbox", { name: "Nombre de semaines" })).toHaveValue("8 semaines");
  await expect(page.getByRole("button", { name: "4", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // La case rouvre la fenêtre ; une recherche sans résultat le dit.
  await model.click();
  await picker.getByRole("searchbox", { name: "Rechercher un modèle" }).fill("zzz introuvable");
  await expect(picker).toContainText("Aucun modèle ne correspond à « zzz introuvable ».");
  await picker.getByRole("button", { name: "Fermer" }).click();
  await expect(model).toContainText("Préparation 10 km");

  // ?modele=<id> : la case arrive remplie.
  await page.goto(`/coach/o/${ORG}/programmes/nouveau?modele=${TEN_K}`);
  await expect(
    page.getByRole("region", { name: "Partir de" }).getByRole("button", {
      name: /^Un modèle de programme/,
    }),
  ).toContainText("Préparation 10 km");

  // ?depart=copie avec un sportif : son dernier programme, et le menu « Programmes d'Inès ».
  const last = sql(
    `select title from public.programs where athlete_id = '${INES}' order by start_date desc limit 1;`,
  );
  await page.goto(`/coach/o/${ORG}/programmes/nouveau?sportif=${INES}&depart=copie`);
  const copied = page
    .getByRole("region", { name: "Partir de" })
    .getByRole("button", { name: /^Un modèle de programme/ });
  await expect(copied).toHaveAttribute("aria-pressed", "true");
  await expect(copied).toContainText(last);
  await expect(copied).toContainText("Programme d'Inès");
  await copied.click();
  await expect(
    page
      .getByRole("dialog", { name: "Un modèle de programme" })
      .getByRole("combobox", { name: "Afficher" })
      .locator("option"),
  ).toHaveText(["Tous", "Mes modèles", "Modèles Coory", "Programmes d'Inès"]);
});
