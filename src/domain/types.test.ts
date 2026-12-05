import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHIFT_PREFS,
  DEFAULT_TAX_PREFS,
  mergeShiftPrefs,
  mergeTaxPrefs,
} from "./types";

describe("types / mergeTaxPrefs", () => {
  it("mengembalikan default bila input null/undefined", () => {
    expect(mergeTaxPrefs(null)).toEqual(DEFAULT_TAX_PREFS);
    expect(mergeTaxPrefs(undefined)).toEqual(DEFAULT_TAX_PREFS);
  });

  it("membatasi tarif pajak di rentang 0..100 dan fallback label kosong", () => {
    expect(mergeTaxPrefs({ enabled: true, defaultRatePct: 150, label: "  " })).toEqual({
      enabled: true,
      defaultRatePct: 100,
      label: "PPN",
    });
    expect(mergeTaxPrefs({ defaultRatePct: -5, label: "PB1" })).toEqual({
      enabled: false,
      defaultRatePct: 0,
      label: "PB1",
    });
  });
});

describe("types / mergeShiftPrefs", () => {
  it("mengembalikan default dan menggabungkan requireOpenShift", () => {
    expect(mergeShiftPrefs(null)).toEqual(DEFAULT_SHIFT_PREFS);
    expect(mergeShiftPrefs({ requireOpenShift: true })).toEqual({ requireOpenShift: true });
  });
});
