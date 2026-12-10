import { expect, test, type Locator, type Page } from "@playwright/test";

import { draftSaved, fillAthleteName, goToCoachSection, menuEntry, startProgram } from "./helpers";

// L'agenda des semaines (maquette « Programme en blocs » v18, tranche 4) : des cases complètes (durée,
// titre, toutes les lignes), « × » puis « Annuler », « + Séance » (dans l'ordre, un jour fixe, 4 par
// jour), « + Semaine » qui copie la dernière, une semaine repliée, les vues de l'ordinateur et du
// téléphone (gardées dans le navigateur), et une case touchée qui ouvre la séance.
// Modèle Coory « Préparation 10 km » : 8 semaines de 4 séances, dans l'ordre (graine de développement).
const TEMPLATE = "7a000000-0000-4000-8000-000000000002";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

// Un sportif neuf et son brouillon « Préparation 10 km ».
async function newProgram(page: Page, project: string): Promise<string> {
  const suffix = `${project}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, `Agenda ${suffix}`);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: `Agenda ${suffix}`, level: 1 })).toBeVisible();
  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";
  // Départ (tranche 5) : le modèle choisi, ses réglages ; « Commencer ».
  await startProgram(page, { athleteId, template: TEMPLATE });
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  return page.url();
}

const weekRegion = (page: Page, index: number) =>
  page.getByRole("region", { name: `Semaine ${index}`, exact: true });
const sessions = (week: Locator) => week.locator("[data-session-key]");
// La case (pas le nom de la séance ouverte dessous, sur ordinateur).
const tile = (week: Locator, title: string) =>
  week.locator("[data-session-key]").getByRole("button", { name: title, exact: true });
// Les titres des séances d'une semaine, dans l'ordre (le titre nomme la case, sa ligne en liste).
const titles = (week: Locator) =>
  sessions(week).evaluateAll((nodes) =>
    nodes.map((node) => {
      const named = node.matches("[aria-labelledby]")
        ? node
        : node.querySelector("[aria-labelledby]");
      const id = named?.getAttribute("aria-labelledby");
      const title = id
        ? document.getElementById(id)
        : node.querySelector("span.truncate.font-semibold");
      return title?.textContent?.trim() ?? "";
    }),
  );
const chooseView = (page: Page, label: string) =>
  page.getByRole("radio", { name: label, exact: true }).dispatchEvent("click");

test("l'agenda : cases complètes, croix et Annuler, + Séance, + Semaine, semaine repliée", async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === "telephone";
  const programUrl = await newProgram(page, testInfo.project.name);
  const week1 = weekRegion(page, 1);

  if (phone) {
    // Téléphone : la liste par défaut (une ligne par séance), puis « De gauche à droite » (les cases).
    await expect(sessions(week1)).toHaveCount(4);
    await expect(sessions(week1).nth(1)).toContainText("Fractionné court");
    await chooseView(page, "De gauche à droite");
  }

  // La case : la durée, le titre, et toutes les lignes de la séance.
  const interval = tile(week1, "Fractionné court");
  await expect(interval).toBeVisible();
  await expect(interval).toContainText("50:00");
  await expect(interval).toContainText("Échauffement");
  await expect(interval).toContainText("400 m");
  await expect(interval).toContainText("km");

  // « × » : la séance sort tout de suite ; « Annuler » la remet à sa place (la première).
  await week1.getByRole("button", { name: "Supprimer la séance « Endurance »" }).click();
  await expect(tile(week1, "Endurance")).toHaveCount(0);
  await expect(sessions(week1)).toHaveCount(3);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(tile(week1, "Endurance")).toBeVisible();
  expect((await titles(week1))[0]).toBe("Endurance");

  // « + Séance » (dans l'ordre) : une séance vide à la fin, « Touche pour écrire ».
  await week1.getByRole("button", { name: "Ajouter une séance à la semaine 1" }).click();
  await expect(sessions(week1)).toHaveCount(5);
  await expect(tile(week1, "Séance vide")).toContainText("Touche pour écrire");

  // « + Semaine » copie la dernière semaine.
  const week8 = await titles(weekRegion(page, 8));
  const saved = draftSaved(page);
  await page.getByRole("button", { name: "Semaine", exact: true }).click();
  await expect(weekRegion(page, 9)).toBeVisible();
  expect(await titles(weekRegion(page, 9))).toEqual(week8);

  // Une semaine se replie : ses séances disparaissent, son en-tête reste.
  const head = week1.getByRole("button", { name: /^Semaine 1\b/ });
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await expect(sessions(week1)).toHaveCount(0);
  await head.click();
  await expect(sessions(week1)).toHaveCount(5);

  // La vue est gardée : rechargée, la page la rouvre (téléphone : « De gauche à droite »).
  await saved;
  await page.goto(programUrl);
  await expect(tile(weekRegion(page, 1), "Fractionné court")).toBeVisible();
  await expect(sessions(weekRegion(page, 9))).toHaveCount(week8.length);

  // Toucher une case ouvre la séance : sa page sur téléphone, sous sa semaine sur ordinateur.
  await tile(weekRegion(page, 1), "Fractionné court").click();
  if (phone) await expect(page).toHaveURL(/\/seances\/[^/?]+/);
  else await expect(page).toHaveURL(/[?&]seance=/);
  await expect(
    page.getByRole("heading", { name: "Fractionné court", level: 2 }).filter({ visible: true }),
  ).toBeVisible();
});

// La séance ouverte dans l'agenda (ordinateur) : sous sa semaine, ou au milieu.
const openTitle = (scope: Page | Locator, name: string) =>
  scope.getByRole("heading", { name, level: 2 }).filter({ visible: true });

test("ordinateur : la séance s'ouvre sous sa semaine, s'enregistre, reste ouverte au rechargement", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Sur téléphone, la séance a sa page.");
  await newProgram(page, testInfo.project.name);
  const week1 = weekRegion(page, 1);

  // Sous sa semaine (vue de gauche à droite), sans quitter l'agenda.
  await tile(week1, "Fractionné court").click();
  await expect(openTitle(week1, "Fractionné court")).toBeVisible();
  await expect(page).not.toHaveURL(/\/seances\//);
  await expect(page).toHaveURL(/[?&]seance=/);

  // Une valeur changée s'enregistre, et la case suit.
  const saved = draftSaved(page);
  await openTitle(week1, "Fractionné court").getByRole("button").click();
  const field = page.getByRole("textbox", { name: "Nom de la séance" });
  await field.fill("Fractionné 400");
  await field.press("Enter");
  await expect(openTitle(week1, "Fractionné 400")).toBeVisible();
  await expect(tile(week1, "Fractionné 400")).toBeVisible();
  await saved;

  // Rechargée, la page rouvre la même séance.
  await page.reload();
  await expect(openTitle(weekRegion(page, 1), "Fractionné 400")).toBeVisible();

  // « × » sur la case de la séance ouverte, puis « Annuler » : elle revient, avec son contenu.
  await weekRegion(page, 1)
    .getByRole("button", { name: "Supprimer la séance « Fractionné 400 »" })
    .click();
  await expect(openTitle(page, "Fractionné 400")).toHaveCount(0);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(tile(weekRegion(page, 1), "Fractionné 400")).toContainText("400 m");
  await expect(openTitle(weekRegion(page, 1), "Fractionné 400")).toBeVisible();

  // Toucher la case ouverte, ou « Fermer la séance », la referme.
  await tile(weekRegion(page, 1), "Fractionné 400").click();
  await expect(openTitle(page, "Fractionné 400")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]seance=/);
  await tile(weekRegion(page, 1), "Endurance").click();
  await expect(openTitle(weekRegion(page, 1), "Endurance")).toBeVisible();
  await page.getByRole("button", { name: "Fermer la séance" }).click();
  await expect(openTitle(page, "Endurance")).toHaveCount(0);

  // Semaines à gauche : la séance s'ouvre au milieu.
  await chooseView(page, "Semaines à gauche");
  const middle = page.getByRole("region", { name: "Séance", exact: true });
  await weekRegion(page, 2).locator("[data-session-key]").first().click();
  await expect(middle.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(middle.getByRole("complementary", { name: "Bibliothèque" })).toBeVisible();
  await expect(page).toHaveURL(/[?&]seance=/);
});

test("l'agenda en jours fixes : « + Séance » un jour choisi, 4 séances au plus par jour", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === "telephone",
    "Le « ⋯ » de la semaine est vérifié sur ordinateur.",
  );
  await newProgram(page, testInfo.project.name);
  const week2 = weekRegion(page, 2);

  await page.getByRole("button", { name: "Plus d'actions sur la semaine 2" }).click();
  await page.getByRole("menuitem", { name: "Passer en jours fixes" }).click();
  await page.getByRole("button", { name: "Fixer les jours" }).click();
  await expect(page.getByText("Jours fixés pour la semaine 2.")).toBeVisible();

  // Un jour libre : « + » y pose une séance ; ensuite « + Séance » ajoute la suivante, jusqu'à 4.
  const free = week2.getByRole("button", { name: /^Ajouter une séance le / }).first();
  const label = (await free.getAttribute("aria-label")) ?? "";
  const day = label.replace("Ajouter une séance le ", "");
  await free.click();
  const another = week2.getByRole("button", { name: `Ajouter une autre séance le ${day}` });
  for (let i = 0; i < 3; i += 1) await another.click();
  await expect(sessions(week2)).toHaveCount(8);
  await expect(another).toHaveCount(0);
  await expect(week2.getByRole("button", { name: `Ajouter une séance le ${day}` })).toHaveCount(0);
});

test("l'agenda sur ordinateur : la vue « Semaines à gauche », gardée au rechargement", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Vue de l'ordinateur.");
  const programUrl = await newProgram(page, testInfo.project.name);

  await chooseView(page, "Semaines à gauche");
  const list = page.getByRole("region", { name: "Semaines", exact: true });
  await expect(sessions(weekRegion(page, 1))).toHaveCount(4);
  await expect(list.locator("[data-week]")).toHaveCount(8);
  await expect(
    page
      .getByRole("region", { name: "Séance", exact: true })
      .getByText(/^Choisis une séance à gauche/),
  ).toBeVisible();

  await page.goto(programUrl);
  await expect(page.getByRole("region", { name: "Semaines", exact: true })).toBeVisible();
  await chooseView(page, "De gauche à droite");
  await expect(page.getByRole("region", { name: "Semaines", exact: true })).toHaveCount(0);
  await expect(tile(weekRegion(page, 1), "Fractionné court")).toBeVisible();
});

// Les menus (tâche 6) : le « ⋯ » d'une case (ActionMenu) et celui d'une semaine (MoreMenu).
const tileMenu = async (page: Page, week: Locator, title: string, entry: RegExp) => {
  await week.getByRole("button", { name: `Actions de la séance « ${title} »` }).click();
  await page.getByRole("dialog").getByRole("button", { name: entry }).click();
};
const weekMenu = async (page: Page, index: number, entry: string) => {
  await page
    .getByRole("button", { name: `Plus d'actions sur la semaine ${index}` })
    .filter({ visible: true })
    .click();
  await menuEntry(page, entry).click();
};
const weekCount = (page: Page) => page.locator("[data-week]").filter({ visible: true });

test("les menus : faire évoluer, copier, changer de place, dupliquer, renommer, allégée, supprimer", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const phone = testInfo.project.name === "telephone";
  await newProgram(page, testInfo.project.name);
  if (phone) await chooseView(page, "De gauche à droite");

  // Faire évoluer à partir de la semaine 1 : l'aperçu, puis Appliquer. Relecture de la tranche 4 :
  // « Annuler » rend les séances d'avant (la musculation de la semaine 2 monte, puis revient) ; on
  // réapplique ensuite.
  const renfo = tile(weekRegion(page, 2), "Renfo jambes et chevilles");
  const before = await renfo.textContent();
  await weekMenu(page, 1, "Faire évoluer à partir d'ici");
  const evolve = page.getByRole("dialog", { name: "Faire évoluer à partir de la semaine 1" });
  await expect(evolve).toContainText("S1 6 × · S2 7 ×");
  await evolve.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByText("Semaines 2 à 8 mises à jour.")).toBeVisible();
  await expect(tile(weekRegion(page, 2), "Fractionné court")).toContainText(/×\s?7/);
  await expect(renfo).not.toHaveText(before ?? "");
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(renfo).toHaveText(before ?? "");
  await weekMenu(page, 1, "Faire évoluer à partir d'ici");
  await evolve.getByRole("button", { name: "Appliquer" }).click();
  await expect(renfo).not.toHaveText(before ?? "");

  // Copier dans les semaines suivantes.
  await tileMenu(page, weekRegion(page, 1), "Endurance", /^Copier dans les semaines suivantes/);
  await expect(page.getByText("Séance copiée sur les 7 semaines suivantes.")).toBeVisible();
  await expect(sessions(weekRegion(page, 2))).toHaveCount(5);

  // Changer de place (dans l'ordre) : « Fractionné court » passe en premier.
  await tileMenu(page, weekRegion(page, 1), "Fractionné court", /^Changer de place/);
  await page
    .getByRole("dialog", { name: "Place de la séance" })
    .getByRole("button", { name: /^Séance 1/ })
    .click();
  await expect.poll(async () => (await titles(weekRegion(page, 1)))[0]).toBe("Fractionné court");

  // Dupliquer la semaine : la copie arrive juste après.
  await weekMenu(page, 1, "Dupliquer la semaine");
  await expect(page.getByText("Semaine dupliquée : c'est la semaine 2.")).toBeVisible();
  await expect(weekCount(page)).toHaveCount(9);
  expect(await titles(weekRegion(page, 2))).toEqual(await titles(weekRegion(page, 1)));

  // Renommer la semaine.
  await weekMenu(page, 1, "Renommer la semaine");
  const rename = page.getByRole("dialog", { name: "Renommer la semaine 1" });
  await rename.getByLabel("Nom de la semaine").fill("Choc");
  await rename.getByRole("button", { name: "Renommer" }).click();
  await expect(weekRegion(page, 1).getByRole("button", { name: /^Semaine 1 Choc/ })).toBeVisible();

  // Allégée : l'étiquette, puis le menu propose de l'enlever.
  await weekMenu(page, 2, "Marquer comme allégée");
  await expect(weekRegion(page, 2).getByText("allégée", { exact: true })).toBeVisible();
  await weekMenu(page, 2, "Ce n'est plus une semaine allégée");
  await expect(weekRegion(page, 2).getByText("allégée", { exact: true })).toHaveCount(0);

  // Supprimer : jusqu'à la dernière, refusée.
  for (let left = 9; left > 1; left -= 1) {
    await weekMenu(page, 1, "Supprimer la semaine");
    await page
      .getByRole("button", { name: "Supprimer la semaine", exact: true })
      .filter({ visible: true })
      .last()
      .click();
    await expect(weekCount(page)).toHaveCount(left - 1);
    // Le message d'avant (et son « Annuler ») est remplacé : relecture de la tranche 4.
    if (left === 9) await expect(page.getByText("Semaine supprimée.").first()).toBeVisible();
  }
  await weekMenu(page, 1, "Supprimer la semaine");
  await expect(page.getByText("Il faut garder au moins une semaine.")).toBeVisible();
  await expect(weekCount(page)).toHaveCount(1);
});

// Relecture de la tranche 4 : la vue Liste (téléphone par défaut, « Semaines à gauche » sur
// ordinateur) a le même « ⋯ » que la case ; au doigt, « ⋯ » et « × » ont chacun 44 px.
test("la liste a le menu de la séance ; au doigt, « ⋯ » et « × » font 44 px", async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === "telephone";
  await newProgram(page, testInfo.project.name);
  if (!phone) await chooseView(page, "Semaines à gauche");
  await tileMenu(page, weekRegion(page, 1), "Endurance", /^Copier dans les semaines suivantes/);
  await expect(page.getByText("Séance copiée sur les 7 semaines suivantes.")).toBeVisible();

  if (!phone) return;
  await chooseView(page, "De gauche à droite");
  const week = weekRegion(page, 1);
  const menu = week.getByRole("button", { name: "Actions de la séance « Endurance »" });
  const remove = week.getByRole("button", { name: "Supprimer la séance « Endurance »" });
  // Le point touché à 8 px au-dessus du dessin de « ⋯ », et à 8 px à gauche de celui de « × ».
  const hit = async (target: Locator, dx: number, dy: number) => {
    const box = await target.boundingBox();
    if (!box) throw new Error("bouton invisible");
    const x = dx < 0 ? box.x + dx : box.x + box.width / 2;
    const y = dy < 0 ? box.y + dy : box.y + box.height / 2;
    return page.evaluate(
      ([px, py]) =>
        document.elementFromPoint(px!, py!)?.closest("button")?.getAttribute("aria-label"),
      [x, y],
    );
  };
  expect(await hit(menu, 0, -8)).toBe("Actions de la séance « Endurance »");
  expect(await hit(remove, -8, 0)).toBe("Supprimer la séance « Endurance »");
});

// Relecture de la tranche 4 : une séance « sans jour » dans une semaine en jours fixes reste visible.
test("jours fixes : une séance sans jour reste dans la semaine", async ({ page }, testInfo) => {
  const phone = testInfo.project.name === "telephone";
  await newProgram(page, testInfo.project.name);
  await page
    .getByRole("button", { name: "Plus d'actions sur la semaine 1" })
    .filter({ visible: true })
    .click();
  await menuEntry(page, "Passer en jours fixes").click();
  await page.getByRole("button", { name: "Fixer les jours" }).click();
  if (phone) await chooseView(page, "De gauche à droite");
  await tileMenu(page, weekRegion(page, 1), "Endurance", /^Changer de jour/);
  const picker = page.getByRole("dialog", { name: "Jour de la séance" });
  await picker.getByRole("button", { name: /^Sans jour/ }).click();
  await picker.getByRole("button", { name: "Valider" }).click();
  await expect(weekRegion(page, 1).getByText("Sans jour", { exact: true })).toBeVisible();
  await expect(tile(weekRegion(page, 1), "Endurance")).toBeVisible();
});

// 10/12 (Q14, choix a d'Antonino) : une séance avec le coach porte un bandeau plein en tête de sa
// case, « Sam 31 · 10:00 », qui ne dépasse pas de la case et n'est pas coupé.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const HYROX_PROGRAM = "f1000000-0000-4000-8000-000000000001";
test("la séance avec le coach : un bandeau « Sam 31 · 10:00 » en tête de sa case", async ({
  page,
}, testInfo) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/${HYROX_PROGRAM}`);
  const week = weekRegion(page, 1);
  if (testInfo.project.name === "telephone") {
    // La liste (vue du téléphone par défaut) : le même noir plein, sur la deuxième ligne.
    await expect(sessions(week).filter({ hasText: "Circuit Hyrox" })).toContainText(
      "Avec le coach, Sam 31 · 10:00",
    );
    await chooseView(page, "De gauche à droite");
  }
  const card = tile(week, "Circuit Hyrox");
  await expect(card).toHaveAccessibleDescription(/Avec le coach, Sam 31 · 10:00/);
  const banner = card.locator("span").filter({ hasText: /^Avec le coach, Sam 31 · 10:00$/ });
  await expect(banner).toHaveCount(1);
  const [outer, band] = [await card.boundingBox(), await banner.boundingBox()];
  if (!outer || !band) throw new Error("case ou bandeau invisible");
  expect(band.x).toBeGreaterThanOrEqual(outer.x);
  expect(band.x + band.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
  expect(band.y - outer.y).toBeLessThanOrEqual(2);
  // Le texte tient sur la ligne (pas de « … »).
  const cut = await banner
    .locator("span.truncate")
    .evaluate((node) => node.scrollWidth > node.clientWidth);
  expect(cut).toBe(false);
});
