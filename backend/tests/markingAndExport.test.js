import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  MARKING_CATEGORIES,
  MARKING_CRITERIA,
  assertSubmissionCanBeMarked,
  validateAndComputeMarking,
} from "../src/config/markingCriteria.js";
import {
  buildWorksheetXml,
  generateXlsxBuffer,
} from "../src/utils/xlsxExport.js";

describe("markingCriteria & validateAndComputeMarking", () => {
  test("each of the 3 categories sums to exactly 100 max points", () => {
    for (const category of MARKING_CATEGORIES) {
      const sum = MARKING_CRITERIA.reduce(
        (acc, c) => acc + (c.maxPoints[category] ?? 0),
        0,
      );
      assert.equal(sum, 100, `Expected 100 max points for ${category}`);
    }
  });

  test("validates and sums marks for Category 1 (High Performance Concrete Structure)", () => {
    const result = validateAndComputeMarking(
      "High Performance Concrete Structure",
      [
        {
          key: "design_technical_excellence",
          marks: 28,
          remarks1: "Strong structural analysis",
          remarks2: "Compliant with BNBC",
          juryRemarks: "Top tier",
        },
        { key: "innovation_optimization", marks: 8.5, remarks1: "", remarks2: "", juryRemarks: "" },
        { key: "sustainability_environmental", marks: 18 },
        { key: "constructability_implementation", marks: 14 },
        { key: "circularity_resource_efficiency", marks: null, remarks1: "N/A note" },
        { key: "lifecycle_cost_value", marks: 9 },
        { key: "presentation_documentation", marks: 13.5 },
      ],
    );

    assert.equal(result.isMarked, true);
    assert.equal(result.totalMarks, 91);
    assert.equal(result.criteriaScores.length, 7);
    assert.equal(result.criteriaScores[0].remarks1, "Strong structural analysis");
    assert.equal(result.criteriaScores[0].remarks2, "Compliant with BNBC");
    assert.equal(result.criteriaScores[0].juryRemarks, "Top tier");
    assert.equal(result.criteriaScores[4].marks, null);
  });

  test("rejects marks exceeding category maximums", () => {
    // Cat 1 max for Innovation & Optimization is 10 (whereas Cat 2 is 15, Cat 3 is 25)
    assert.throws(
      () =>
        validateAndComputeMarking("High Performance Concrete Structure", [
          { key: "innovation_optimization", marks: 12 },
        ]),
      /must be between 0 and 10/,
    );

    // Cat 3 max for Presentation & Documentation is 10 (whereas Cat 1 is 15)
    assert.throws(
      () =>
        validateAndComputeMarking("Visionary Design", [
          { key: "presentation_documentation", marks: 12 },
        ]),
      /must be between 0 and 10/,
    );
  });

  test("rejects scoring Circularity & Resource Efficiency (—) under categories 1, 2, 3", () => {
    for (const category of MARKING_CATEGORIES) {
      assert.throws(
        () =>
          validateAndComputeMarking(category, [
            { key: "circularity_resource_efficiency", marks: 5 },
          ]),
        /not applicable/,
      );
    }
  });

  test("rejects negative marks and unknown categories", () => {
    assert.throws(
      () =>
        validateAndComputeMarking("Advanced Construction Technology & Circularity", [
          { key: "design_technical_excellence", marks: -1 },
        ]),
      /between 0 and 30/,
    );

    assert.throws(
      () => validateAndComputeMarking("Unknown Category", []),
      /restricted to valid categories/,
    );
  });

  test("marks empty submission with remarks only as isMarked=false", () => {
    const result = validateAndComputeMarking("Visionary Design", [
      { key: "design_technical_excellence", marks: null, juryRemarks: "Needs review" },
    ]);
    assert.equal(result.isMarked, false);
    assert.equal(result.totalMarks, 0);
    assert.equal(result.criteriaScores[0].juryRemarks, "Needs review");
  });

  test("assertSubmissionCanBeMarked rejects DRAFT submissions and allows submitted statuses", () => {
    assert.throws(
      () => assertSubmissionCanBeMarked({ status: "DRAFT" }),
      /has not been submitted yet/,
    );
    assert.doesNotThrow(() =>
      assertSubmissionCanBeMarked({ status: "SUBMITTED" }),
    );
    assert.doesNotThrow(() =>
      assertSubmissionCanBeMarked({ status: "UNDER_REVIEW" }),
    );
  });
});

describe("xlsxExport", () => {
  test("buildWorksheetXml escapes special XML characters and keeps phone strings as inlineStr", () => {
    const xml = buildWorksheetXml(
      ["Applicant ID", "Name", "Marks", "Phone No"],
      [["HSEA26-123456", "A & B <Engineers>", 88.5, "01712345678"]],
    );
    assert.match(xml, /t="inlineStr"/);
    assert.match(xml, /A &amp; B &lt;Engineers&gt;/);
    assert.match(xml, /<c r="C2" s="1" t="n"><v>88\.5<\/v><\/c>/);
    assert.match(xml, /<c r="D2" s="1" t="inlineStr"><is><t xml:space="preserve">01712345678<\/t><\/is><\/c>/);
  });

  test("generateXlsxBuffer returns a valid ZIP/XLSX buffer", async () => {
    const buf = await generateXlsxBuffer({
      sheetName: "Category 1: High Performance",
      columns: ["Applicant ID", "Name", "Marks"],
      rows: [["HSEA26-ABCDEF", "Test Applicant", 95]],
    });
    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.length > 200);
    // ZIP magic bytes PK\x03\x04
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);
    assert.equal(buf[2], 0x03);
    assert.equal(buf[3], 0x04);
  });
});
