import { expect, test, type Page } from "@playwright/test";

// PDF du programme (tranche 6, maquette v18) : un livre tiré de la version publiée, au format
// téléphone (par défaut) ou A4 à imprimer, servi seulement au coach de l'organisation.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
// Graine de développement : programme publié (v1) de Léa Vandenberghe, et un brouillon jamais publié.
const PUBLISHED = "f1000000-0000-4000-8000-000000000008";
const LEA = "da000000-0000-4000-8000-000000000015";
const NEVER_PUBLISHED = "f1000000-0000-4000-8000-000000000021";
const pdfUrl = (programId: string) => `/coach/o/${ORG}/programmes/${programId}/pdf`;

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

test("le coach télécharge le PDF d'un programme publié, au téléphone ou en A4", async ({
  page,
}) => {
  await login(page);
  const response = await page.request.get(pdfUrl(PUBLISHED));
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/pdf");
  expect(response.headers()["content-disposition"]).toContain("Programme - ");
  expect(response.headers()["content-disposition"]).toContain("telephone.pdf");
  expect(response.headers()["cache-control"]).toContain("no-store");
  const phone = (await response.body()).toString("latin1");
  expect(phone.slice(0, 5)).toBe("%PDF-");
  expect(phone).toMatch(/\/MediaBox \[0 0 360 /);
  const a4 = await page.request.get(`${pdfUrl(PUBLISHED)}?format=a4`);
  expect(a4.status()).toBe(200);
  expect(a4.headers()["content-disposition"]).toContain("A4.pdf");
  expect((await a4.body()).toString("latin1")).toMatch(/\/MediaBox \[0 0 595\.\d+ 841\.\d+\]/);
  // Les deux PDF séparés n'existent plus.
  for (const old of ["agenda", "fiches"])
    expect((await page.request.get(`${pdfUrl(PUBLISHED)}/${old}`)).status(), old).toBe(404);
});

test("pas de PDF pour un brouillon jamais publié ni pour un programme inconnu", async ({
  page,
}) => {
  await login(page);
  expect((await page.request.get(pdfUrl(NEVER_PUBLISHED))).status()).toBe(404);
  expect((await page.request.get(pdfUrl("f1000000-0000-4000-8000-0000000000ff"))).status()).toBe(
    404,
  );
  expect((await page.request.get(pdfUrl("pas-un-identifiant"))).status()).toBe(404);
});

test("sans session, le PDF renvoie à la connexion", async ({ request }) => {
  const response = await request.get(pdfUrl(PUBLISHED));
  expect(response.url()).toContain("/login");
  expect(response.headers()["content-type"]).not.toBe("application/pdf");
});

// Onglet Agenda de la fiche (15/11/2026, D-186) : le bouton PDF de l'en-tête ouvre le PDF complet dans
// un nouvel onglet (D-211 : plus de menu à deux choix).
test("onglet Agenda : le bouton PDF du programme ouvre le PDF complet", async ({ page }) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/sportifs/${LEA}?onglet=agenda&semaine=1`);
  const button = page.getByRole("link", { name: "PDF du programme" }).filter({ visible: true });
  await expect(button.first()).toBeVisible();
  await expect(button.first()).toHaveAttribute("target", "_blank");
  const href = await button.first().getAttribute("href");
  expect(href).toMatch(
    new RegExp(`^/coach/o/${ORG}/programmes/${PUBLISHED}/pdf(#nameddest=week-\\d+)?$`),
  );
  const response = await page.request.get(href!.split("#")[0]!);
  expect(response.headers()["content-type"]).toBe("application/pdf");
});
