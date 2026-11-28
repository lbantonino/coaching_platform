import type { Metadata } from "next";

import AgendaPage from "../../../page";

export const metadata: Metadata = {
  title: "Agenda",
};

// « Modifier la séance » n'est plus une page (28/11/2026) : l'agenda de sa date, la fenêtre de la
// séance ouverte sur son formulaire complet (comme …/agenda?seance=…&modifier=1), sans redirection.
export default function EditSessionPage({
  params,
  searchParams,
}: PageProps<"/coach/o/[orgId]/agenda/seances/[sessionId]/modifier">) {
  return (
    <AgendaPage
      params={params}
      searchParams={Promise.all([params, searchParams]).then(([{ sessionId }, query]) => ({
        ...query,
        seance: sessionId,
        modifier: "1",
      }))}
    />
  );
}
