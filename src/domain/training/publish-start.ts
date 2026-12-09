// « À partir du lundi … ⌄ » dans la fenêtre « Publier » (maquette v18, tranche 7) : le coach choisit le
// lundi de début au moment de publier. Dates AAAA-MM-JJ, calcul en UTC (comme le reste du programme).

const DAY_MS = 86_400_000;
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);

function addDays(iso: string, days: number): string {
  return toIso(new Date(asDate(iso).getTime() + days * DAY_MS));
}

function mondayOf(iso: string): string {
  return addDays(iso, -((asDate(iso).getUTCDay() + 6) % 7));
}

// La date du brouillon (même passée : c'est celle qu'il a), puis `count` lundis à partir du lundi de la
// semaine d'aujourd'hui ; triés, sans doublon.
export function publishMondays(current: string, today: string, count = 26): string[] {
  const first = mondayOf(today);
  const mondays = Array.from({ length: count }, (_, index) => addDays(first, index * 7));
  return [...new Set([current, ...mondays])].sort();
}

const dayMonth = new Intl.DateTimeFormat("fr-BE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

// « lundi 30 novembre » ; l'année seulement quand elle n'est pas celle d'aujourd'hui.
export function mondayLabel(iso: string, today: string): string {
  const label = dayMonth.format(asDate(iso));
  return iso.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${iso.slice(0, 4)}`;
}
