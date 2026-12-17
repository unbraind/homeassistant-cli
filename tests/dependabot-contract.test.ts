import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const config: unknown = parse(readFileSync(".github/dependabot.yml", "utf8"));

describe("Dependabot update policy", () => {
  it("uses the Bun ecosystem for the root bun.lock and retains the update policies", () => {
    expect(config).toEqual({
      version: 2,
      updates: [
        {
          "package-ecosystem": "bun",
          directory: "/",
          schedule: { interval: "weekly" },
          "open-pull-requests-limit": 10,
          ignore: [
            { "dependency-name": "typescript", "update-types": ["version-update:semver-major"] },
            { "dependency-name": "@types/node", "update-types": ["version-update:semver-major"] },
          ],
          groups: {
            "runtime-dependencies": { "dependency-type": "production" },
            "development-dependencies": { "dependency-type": "development" },
          },
        },
        {
          "package-ecosystem": "github-actions",
          directory: "/",
          schedule: { interval: "weekly" },
          groups: { "github-actions": { patterns: ["*"] } },
        },
      ],
    });
  });
});
