import { describe, expect, it } from "vitest";

import { athleteChoiceDetail } from "@/features/programs/athlete-choices";

// « Pour qui ? » (tranche 5) : sous le nom de chaque sportif, ses repères (VMA, FTP) s'il en a.
describe("athleteChoiceDetail", () => {
  it("écrit la VMA en km/h (virgule) et la FTP en watts", () => {
    expect(athleteChoiceDetail({ vmaKmh: 16.5, ftpWatts: 250 })).toBe("VMA 16,5 km/h · FTP 250 W");
  });
  it("arrondit la VMA au dixième", () => {
    expect(athleteChoiceDetail({ vmaKmh: 14.0078, ftpWatts: null })).toBe("VMA 14 km/h");
  });
  it("garde la FTP seule", () => {
    expect(athleteChoiceDetail({ vmaKmh: null, ftpWatts: 310 })).toBe("FTP 310 W");
  });
  it("rien sans repère", () => {
    expect(athleteChoiceDetail({ vmaKmh: null, ftpWatts: null })).toBeNull();
  });
});
