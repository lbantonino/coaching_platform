import type { ReactNode } from "react";

// Agenda (28/11/2026) : la page, et par-dessus elle la fenêtre d'une séance touchée dans l'agenda
// (@modal/(.)seances/[sessionId]). Partout ailleurs, l'emplacement de la fenêtre reste vide.
export default function AgendaLayout({
  children,
  modal,
}: {
  children: ReactNode;
  modal: ReactNode;
}) {
  return (
    <>
      {children}
      {modal}
    </>
  );
}
