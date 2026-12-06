import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { buildSubmissionFilterClause } from "../src/services/admin.service.js";

describe("buildSubmissionFilterClause marking/comment filters", () => {
  test("no filters → empty WHERE", () => {
    assert.equal(buildSubmissionFilterClause({}).where, "");
  });

  test("MARKED / NOT_MARKED", () => {
    const marked = buildSubmissionFilterClause({ marking: "MARKED" }).where;
    assert.match(marked, /WHERE EXISTS \(SELECT 1 FROM submission_markings/);
    assert.match(marked, /smf\.is_marked/);
    const notMarked = buildSubmissionFilterClause({ marking: "NOT_MARKED" }).where;
    assert.match(notMarked, /WHERE NOT EXISTS \(SELECT 1 FROM submission_markings/);
  });

  test("COMMENTED / NOT_COMMENTED", () => {
    assert.match(
      buildSubmissionFilterClause({ comments: "COMMENTED" }).where,
      /WHERE EXISTS \(SELECT 1 FROM submission_comments/,
    );
    assert.match(
      buildSubmissionFilterClause({ comments: "NOT_COMMENTED" }).where,
      /WHERE NOT EXISTS \(SELECT 1 FROM submission_comments/,
    );
  });

  test("combines with status/category and keeps param numbering", () => {
    const r = buildSubmissionFilterClause({
      status: "REJECTED",
      category: "X",
      marking: "NOT_MARKED",
      comments: "COMMENTED",
      search: "abc",
    });
    assert.deepEqual(r.values, ["REJECTED", "X", "%abc%"]);
    assert.equal(r.nextParamIndex, 4);
    assert.match(r.where, /s\.status = \$1 AND s\.project_category = \$2 AND NOT EXISTS .* AND EXISTS .* AND \(s\.application_id ILIKE \$3/s);
  });

  test("unknown values are ignored (schema rejects them earlier)", () => {
    assert.equal(buildSubmissionFilterClause({ marking: "x", comments: "y" }).where, "");
  });
});
