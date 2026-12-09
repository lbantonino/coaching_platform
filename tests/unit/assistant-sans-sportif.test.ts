import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import {
  NO_ATHLETE_REFUSAL,
  publicationAthleteRefusal,
} from "@/features/assistant/program-actions";
import { READ_TOOLS } from "@/features/assistant/tools/definitions";
import { inputs } from "@/features/assistant/tools/read";

// Tranche 7 (relecture de la tranche 5, M2) : un brouillon sans sportif existe depuis « Créer un
// programme ». L'assistant doit le voir, et dire au coach comment le publier.
describe("l'assistant et un programme sans sportif", () => {
  it("voir_programmes sans sportif est accepté", () => {
    expect(inputs.voir_programmes.safeParse({}).success).toBe(true);
    expect(
      inputs.voir_programmes.safeParse({ sportif_id: "db000000-0000-4000-8000-000000000001" })
        .success,
    ).toBe(true);
    expect(inputs.voir_programmes.safeParse({ sportif_id: "pas-un-id" }).success).toBe(false);
  });

  it("publier un programme sans sportif : le bon message", () => {
    expect(publicationAthleteRefusal({ athleteId: null })).toBe(NO_ATHLETE_REFUSAL);
    expect(NO_ATHLETE_REFUSAL).toBe(
      "Ce programme n'a pas encore de sportif : choisis-le dans l'éditeur (« Pour qui ? »), puis publie.",
    );
    expect(publicationAthleteRefusal({ athleteId: "db000000-0000-4000-8000-000000000001" })).toBe(
      null,
    );
  });

  it("la description de voir_programmes parle des brouillons sans sportif", () => {
    const tool = READ_TOOLS.find((t) => t.name === "voir_programmes");
    expect(tool?.description).toContain("sans sportif");
    expect(tool?.input_schema.required ?? []).not.toContain("sportif_id");
  });
});
