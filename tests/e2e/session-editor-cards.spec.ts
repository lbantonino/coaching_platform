import { expect, test, type Locator, type Page } from "@playwright/test";

// L'éditeur de séance en blocs (tranche 2 du programme en blocs), relu sur ce que ses parcours ne
// couvrent pas : une ancienne séance (v1) au bloc texte répété, et les cibles tactiles d'un groupe sur
// téléphone. Lecture seule sur les données de démo : rien n'est modifié.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
// « Programme renforcement · bloc 1 » de Chloé (démo) : une séance publiée en v1, avec un bloc texte
// répété (« Circuit », 4 tours).
const CHLOE = "f1000000-0000-4000-8000-000000000004";
// « Prépa HYROX · bloc 2 » d'Inès (démo) : « Circuit Hyrox », un circuit de 5 tours.
const INES = "f1000000-0000-4000-8000-000000000020";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

test("un bloc texte répété (ancienne séance) devient un Répéter, avec ses tours et ses lignes", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/${CHLOE}/seances/s1-1`);
  const repeat = page
    .locator("[data-block]")
    .filter({ has: page.getByRole("button", { name: "Nombre de fois : 4", exact: true }) })
    .first();
  await expect(repeat).toContainText("Circuit · 4 tours");
  await expect(repeat.getByText("10 squats au poids du corps").first()).toBeVisible();
});

test("téléphone : les cibles d'un groupe font 44 px au moins (circuit Hyrox, Répéter)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "telephone", "Les cibles tactiles concernent le téléphone.");
  const tall = async (target: Locator) => {
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  };
  await login(page);

  // Le circuit de 5 tours de « Circuit Hyrox » : son « ⋯ », ses tours, son repos.
  await page.goto(`/coach/o/${ORG}/programmes/${INES}/seances/b2-s1-3`);
  const menu = page.getByRole("button", { name: "Actions : Circuit", exact: true });
  const circuit = page.locator("[data-block]").filter({ has: menu }).first();
  await tall(menu);
  await tall(circuit.getByRole("button", { name: /^Tours : 5/ }));
  await tall(circuit.getByRole("button", { name: /^Repos : / }).first());

  // Le Répéter de l'ancienne séance de Chloé : son nombre de fois.
  await page.goto(`/coach/o/${ORG}/programmes/${CHLOE}/seances/s1-1`);
  await tall(page.getByRole("button", { name: "Nombre de fois : 4", exact: true }));
});
