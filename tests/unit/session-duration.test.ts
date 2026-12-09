import { describe, expect, it } from "vitest";

import { withEstimatedDuration } from "@/domain/training/session-duration";
import type { SessionDraft } from "@/domain/training/session-v2";

import { hyrox, running, strength } from "./pdf-fixtures";

// Durée estimée des séances (décision d'Antonino du 10/11, phase 4) : calculée d'après le contenu,
// et le coach peut la corriger ; une durée corrigée ne bouge plus. Depuis la tranche 7, l'estimation
// se fait sur les blocs (v3, voir blocks-session.test.ts) : une ancienne séance (v2) garde sa durée
// tant qu'elle n'est pas réécrite en blocs.
const draftOf = (session: ReturnType<typeof running>, extra: Partial<SessionDraft> = {}) =>
  ({ ...session, key: "s1", ...extra }) as SessionDraft;

describe("withEstimatedDuration", () => {
  it("une ancienne séance (v2) garde sa durée : plus d'estimation v2", () => {
    const force = draftOf(strength(40));
    expect(withEstimatedDuration(force)).toBe(force);
    const circuit = draftOf(hyrox(3));
    expect(withEstimatedDuration(circuit).durationMinutes).toBe(circuit.durationMinutes);
  });

  it("une durée corrigée par le coach ne bouge plus", () => {
    const manual = draftOf(strength(40), { durationMinutes: 75, durationManual: true });
    expect(withEstimatedDuration(manual).durationMinutes).toBe(75);
  });

  it("sans estimation possible, la durée reste celle de la séance", () => {
    const text = {
      ...draftOf(running(50)),
      content: {
        discipline: "hybrid" as const,
        items: [{ id: "t1", kind: "text" as const, title: "Circuit", lines: ["5 tours"] }],
      },
    };
    expect(withEstimatedDuration(text).durationMinutes).toBe(50);
  });
});
