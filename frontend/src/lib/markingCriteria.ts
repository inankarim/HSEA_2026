/**
 * Single source of truth for submission evaluation criteria and per-category
 * point caps on the frontend. Mirrors backend/src/config/markingCriteria.js.
 */

export const AWARD_CATEGORIES = [
  {
    value: "High Performance Concrete Structure",
    code: "CATEGORY_1",
    shortLabel: "Category 1: High Performance",
    numberLabel: "Category 1",
  },
  {
    value: "Advanced Construction Technology & Circularity",
    code: "CATEGORY_2",
    shortLabel: "Category 2: Advanced Construction",
    numberLabel: "Category 2",
  },
  {
    value: "Visionary Design",
    code: "CATEGORY_3",
    shortLabel: "Category 3: Visionary Design",
    numberLabel: "Category 3",
  },
] as const;

export type AwardCategoryValue = (typeof AWARD_CATEGORIES)[number]["value"];

export interface MarkingCriterionDef {
  key: string;
  label: string;
  description: string;
  maxPoints: Record<AwardCategoryValue, number | null>;
}

export const MARKING_CRITERIA: MarkingCriterionDef[] = [
  {
    key: "design_technical_excellence",
    label: "Design & Technical Excellence",
    description: "Technical quality • Safety • Performance • Compliance",
    maxPoints: {
      "High Performance Concrete Structure": 30,
      "Advanced Construction Technology & Circularity": 30,
      "Visionary Design": 25,
    },
  },
  {
    key: "innovation_optimization",
    label: "Innovation & Optimization",
    description: "Originality • Advanced Solutions • Optimization",
    maxPoints: {
      "High Performance Concrete Structure": 10,
      "Advanced Construction Technology & Circularity": 15,
      "Visionary Design": 25,
    },
  },
  {
    key: "sustainability_environmental",
    label: "Sustainability & Environmental Performance",
    description:
      "Material Efficiency • Durability • Embodied carbon • CO2 reduction",
    maxPoints: {
      "High Performance Concrete Structure": 20,
      "Advanced Construction Technology & Circularity": 20,
      "Visionary Design": 20,
    },
  },
  {
    key: "constructability_implementation",
    label: "Constructability & Practical Implementation",
    description: "Construction technology • Feasibility • Buildability",
    maxPoints: {
      "High Performance Concrete Structure": 15,
      "Advanced Construction Technology & Circularity": 15,
      "Visionary Design": 10,
    },
  },
  {
    key: "circularity_resource_efficiency",
    label: "Circularity & Resource Efficiency",
    description: "Resource • Recycling • Upcycling • Resource conservation",
    maxPoints: {
      "High Performance Concrete Structure": null,
      "Advanced Construction Technology & Circularity": null,
      "Visionary Design": null,
    },
  },
  {
    key: "lifecycle_cost_value",
    label: "Life-Cycle Cost & Value Engineering",
    description: "Cost • Operation • Maintenance and long-term value",
    maxPoints: {
      "High Performance Concrete Structure": 10,
      "Advanced Construction Technology & Circularity": 10,
      "Visionary Design": 10,
    },
  },
  {
    key: "presentation_documentation",
    label: "Presentation & Documentation",
    description: "",
    maxPoints: {
      "High Performance Concrete Structure": 15,
      "Advanced Construction Technology & Circularity": 10,
      "Visionary Design": 10,
    },
  },
];

export function isAwardCategory(value: string | null | undefined): value is AwardCategoryValue {
  return AWARD_CATEGORIES.some((c) => c.value === value);
}

export function getCategoryMeta(value: string | null | undefined) {
  return AWARD_CATEGORIES.find((c) => c.value === value) ?? null;
}
