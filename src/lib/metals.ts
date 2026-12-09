import { z } from "zod";
import composition from "@/data/metal-composition.json";

export const METAL_MODEL = "openai/gpt-6-astra";
export const equipmentInputSchema = z.object({
  label: z.string().trim().max(500),
  description: z.string().trim().max(2000),
  model: z.string().trim().max(200),
  weightKg: z.number().finite().positive().max(10000).nullable(),
}).refine((input) => Boolean(input.label || input.description || input.model), {
  message: "Informe o rótulo, a descrição ou o modelo do equipamento.",
});
export type EquipmentInput = z.infer<typeof equipmentInputSchema>;

export const equipmentCategories = {
  WEEE_Cat1: "Equipamentos de troca de temperatura",
  WEEE_Cat2: "Telas e monitores (incluindo notebooks)",
  WEEE_Cat3: "Lâmpadas",
  WEEE_Cat4a: "Equipamentos grandes, exceto painéis fotovoltaicos",
  WEEE_Cat4b: "Painéis fotovoltaicos",
  WEEE_Cat5: "Equipamentos pequenos, exceto TI e telecomunicações",
  WEEE_Cat6: "TI e telecomunicações de pequeno porte",
} as const;

export const classificationSchema = z.object({
  equipment: z.string().min(1).max(300),
  category: z.enum(["WEEE_Cat1", "WEEE_Cat2", "WEEE_Cat3", "WEEE_Cat4a", "WEEE_Cat4b", "WEEE_Cat5", "WEEE_Cat6"]).nullable(),
  identificationConfidence: z.enum(["baixa", "media", "alta"]),
  reasoning: z.string().min(1).max(1800),
  assumptions: z.array(z.string().max(500)).max(8),
});
export type EquipmentClassification = z.infer<typeof classificationSchema>;

export function buildMetalEstimate(input: EquipmentInput, classification: EquipmentClassification) {
  const category = classification.category;
  const supported = category !== null && classification.identificationConfidence !== "baixa";
  // Category-average composition cannot establish high confidence for an individual model.
  const compositionConfidence = "baixa" as const;
  const metals = supported && category ? composition.categories[category].map((metal) => ({
    ...metal,
    gramsPerKg: metal.ppm / 1000,
    grams: input.weightKg === null ? null : input.weightKg * metal.ppm / 1000,
    confidence: compositionConfidence,
    sourceId: composition.sourceId,
  })) : [];
  return {
    input,
    classification,
    categoryName: category ? equipmentCategories[category] : null,
    supported,
    compositionConfidence,
    metals,
    source: {
      sourceId: composition.sourceId, title: composition.title, authors: composition.authors,
      url: composition.url, fileUrl: composition.fileUrl, methodologyUrl: composition.methodologyUrl,
      categoryKeyUrl: composition.categoryKeyUrl, license: composition.license,
      version: composition.version, publishedAt: composition.publishedAt,
      referenceYear: composition.referenceYear, scenario: composition.scenario,
      stockFlow: composition.stockFlow, sha256: composition.sha256, method: composition.method,
    },
    model: METAL_MODEL,
    generatedAt: new Date().toISOString(),
    limitations: [
      "Estimativa de composição média por categoria; não é ficha técnica do modelo informado nem análise laboratorial.",
      "Base europeia de referência 2023 (cenário BAU); diferenças de país, fabricação, bateria e desmontagem podem ser relevantes.",
      "Confiança qualitativa, não probabilidade estatística. A base não fornece intervalo de incerteza por equipamento.",
      "Metal potencialmente contido não equivale a metal recuperável. Não altera ELP, hash, MTR ou CDF e não comprova conformidade.",
      "A lista não abrange todos os elementos, materiais ou substâncias perigosas presentes.",
    ],
  };
}
export type MetalEstimate = ReturnType<typeof buildMetalEstimate>;