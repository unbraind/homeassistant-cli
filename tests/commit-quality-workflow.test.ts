import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(readFileSync(".github/workflows/commit-quality.yml", "utf8"));

describe("commit quality workflow", () => {
  it("runs the same title validation on ordinary pull request events", () => {
    expect(workflow.on).toEqual({
      pull_request: { types: ["opened", "edited", "synchronize", "reopened"] },
      workflow_dispatch: null,
    });
    expect(workflow.permissions).toEqual({ "pull-requests": "read" });
    expect(workflow.jobs["pr-title"]).toMatchObject({
      if: "github.event_name == 'pull_request'",
      steps: [{
        uses: expect.stringMatching(/^amannn\/action-semantic-pull-request@/),
        with: { types: "feat\nfix\ndocs\ntest\nrefactor\nchore\nperf\n", requireScope: false },
      }],
    });
    expect(workflow.jobs["commit-audit"].if).toBe("github.event_name == 'workflow_dispatch'");
  });
});
