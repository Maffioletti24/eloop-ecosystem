import { describe, expect, test } from "bun:test";
import { buildMetalEstimate, equipmentInputSchema } from "../src/lib/metals";

const input = { label: "", description: "Computador desktop completo", model: "", weightKg: 2 };
const classification = {
  equipment: "Desktop", category: "WEEE_Cat6" as const,
  identificationConfidence: "alta" as const, reasoning: "TI de pequeno porte", assumptions: [],
};

describe("Equipment metal estimates", () => {
  test("accepts label alone", () => {
    expect(equipmentInputSchema.safeParse({ ...input, description: "", label: "Notebook" }).success).toBe(true);
  });
  test("accepts description alone", () => {
    expect(equipmentInputSchema.safeParse(input).success).toBe(true);
  });
  test("accepts model alone", () => {
    expect(equipmentInputSchema.safeParse({ ...input, description: "", model: "Dell Optiplex 7010" }).success).toBe(true);
  });
  test("rejects empty identification", () => {
    expect(equipmentInputSchema.safeParse({ ...input, description: "" }).success).toBe(false);
  });
  test("derives quantities from cited ppm, not model guesses", () => {
    const result = buildMetalEstimate(input, classification);
    const copper = result.metals.find((metal) => metal.symbol === "Cu");
    expect(copper?.gramsPerKg).toBeCloseTo(31.978706575, 6);
    expect(copper?.grams).toBeCloseTo(63.95741315, 6);
    expect(copper?.sourceId).toBe("futuram-weee-14.2");
    expect(result.source.url).toBe("https://doi.org/10.5281/zenodo.17789750");
  });
  test("keeps category-average composition confidence low despite high identification confidence", () => {
    expect(buildMetalEstimate(input, classification).metals.every((metal) => metal.confidence === "baixa")).toBe(true);
    expect(buildMetalEstimate(input, classification).metals.length).toBeGreaterThan(0);
  });
  test("does not invent equipment weight", () => {
    const result = buildMetalEstimate({ ...input, weightKg: null }, classification);
    expect(result.metals.find((metal) => metal.symbol === "Cu")?.grams).toBeNull();
  });
  test("withholds quantities for insufficient identification", () => {
    expect(buildMetalEstimate(input, { ...classification, identificationConfidence: "baixa" }).metals).toEqual([]);
  });
  test("withholds quantities for unsupported equipment", () => {
    expect(buildMetalEstimate(input, { ...classification, category: null }).metals).toEqual([]);
  });
  test("rejects invalid measured weights", () => {
    for (const weightKg of [0, -1, Infinity, NaN]) {
      expect(equipmentInputSchema.safeParse({ ...input, weightKg }).success).toBe(false);
    }
  });
});