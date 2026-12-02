import { ApiError } from "../middleware/error.middleware.js";

/**
 * Single source of truth for submission evaluation criteria and per-category
 * point caps. Mirrors frontend/src/lib/markingCriteria.ts.
 *
 * Categories map strictly to submissions.project_category:
 *   - Category 1: High Performance Concrete Structure
 *   - Category 2: Advanced Construction Technology & Circularity
 *   - Category 3: Visionary Design
 */

export const MARKING_CATEGORIES = [
  "High Performance Concrete Structure",
  "Advanced Construction Technology & Circularity",
  "Visionary Design",
];

export const CATEGORY_SHORT_LABELS = {
  "High Performance Concrete Structure": "Category 1: High Performance",
  "Advanced Construction Technology & Circularity":
    "Category 2: Advanced Construction",
  "Visionary Design": "Category 3: Visionary Design",
};

export const MARKING_CRITERIA = [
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

const CRITERIA_BY_KEY = new Map(MARKING_CRITERIA.map((c) => [c.key, c]));

export function isValidMarkingCategory(category) {
  return (
    typeof category === "string" && MARKING_CATEGORIES.includes(category)
  );
}

export function assertSubmissionCanBeMarked(submission) {
  if (!submission) {
    throw new ApiError("Submission not found.", 404);
  }
  if (submission.status === "DRAFT") {
    throw new ApiError(
      "Cannot mark a submission that has not been submitted yet (DRAFT).",
      409,
    );
  }
}

/**
 * Returns the category-specific marking criteria skeleton (with empty marks
 * and remarks) so the frontend always receives consistent rows.
 */
export function buildDefaultMarkingEntries(projectCategory) {
  if (!isValidMarkingCategory(projectCategory)) return [];
  return MARKING_CRITERIA.map((c) => ({
    key: c.key,
    marks: null,
    remarks1: "",
    remarks2: "",
    juryRemarks: "",
  }));
}

/**
 * Validates submitted marking rows against the submission's category rubric,
 * enforcing per-criterion maximums and locking non-applicable (—) criteria.
 */
export function validateAndComputeMarking(projectCategory, entries) {
  if (!isValidMarkingCategory(projectCategory)) {
    throw new ApiError(
      "Marking is restricted to valid categories (High Performance Concrete Structure, Advanced Construction Technology & Circularity, or Visionary Design).",
      422,
    );
  }

  if (!Array.isArray(entries)) {
    throw new ApiError("Marking entries must be an array.", 422);
  }

  const incomingByKey = new Map();
  for (const item of entries) {
    if (!item || typeof item.key !== "string") {
      throw new ApiError("Each marking entry must include a valid key.", 422);
    }
    if (!CRITERIA_BY_KEY.has(item.key)) {
      throw new ApiError(`Unknown marking criterion: ${item.key}`, 422);
    }
    incomingByKey.set(item.key, item);
  }

  let totalMarks = 0;
  let hasAnyScore = false;
  const normalized = [];

  for (const criterion of MARKING_CRITERIA) {
    const incoming = incomingByKey.get(criterion.key) || {};
    const maxPoints = criterion.maxPoints[projectCategory];

    let marks = null;
    const rawMarks = incoming.marks;

    if (maxPoints === null) {
      if (rawMarks !== null && rawMarks !== undefined && rawMarks !== "") {
        throw new ApiError(
          `"${criterion.label}" is not applicable (—) for ${projectCategory} and cannot be scored.`,
          422,
        );
      }
      marks = null;
    } else if (rawMarks !== null && rawMarks !== undefined && rawMarks !== "") {
      const numeric =
        typeof rawMarks === "number" ? rawMarks : Number(String(rawMarks).trim());
      if (!Number.isFinite(numeric)) {
        throw new ApiError(
          `Marks for "${criterion.label}" must be a valid number.`,
          422,
        );
      }
      if (numeric < 0 || numeric > maxPoints) {
        throw new ApiError(
          `Marks for "${criterion.label}" must be between 0 and ${maxPoints}.`,
          422,
        );
      }
      marks = Math.round(numeric * 100) / 100;
      totalMarks += marks;
      hasAnyScore = true;
    }

    const remarks1 =
      typeof incoming.remarks1 === "string"
        ? incoming.remarks1.trim().slice(0, 2000)
        : "";
    const remarks2 =
      typeof incoming.remarks2 === "string"
        ? incoming.remarks2.trim().slice(0, 2000)
        : "";
    const juryRemarks =
      typeof incoming.juryRemarks === "string"
        ? incoming.juryRemarks.trim().slice(0, 2000)
        : "";

    normalized.push({
      key: criterion.key,
      marks,
      remarks1,
      remarks2,
      juryRemarks,
    });
  }

  totalMarks = Math.round(totalMarks * 100) / 100;

  return {
    criteriaScores: normalized,
    totalMarks,
    isMarked: hasAnyScore,
  };
}
