import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"));

describe("npm package metadata", () => {
  it("points the homepage at the product website", () => {
    expect(manifest).toHaveProperty("homepage", "https://unbrained.dev/projects/homeassistant-cli");
  });

  it("links the package author", () => {
    expect(manifest).toHaveProperty("author", {
      name: "unbrained",
      url: "https://unbrained.dev/about",
    });
  });

  it("keeps the existing source and issue tracker links", () => {
    expect(manifest).toHaveProperty("repository", {
      type: "git",
      url: "https://github.com/unbraind/homeassistant-cli",
    });
    expect(manifest).toHaveProperty("bugs", {
      url: "https://github.com/unbraind/homeassistant-cli/issues",
    });
  });
});
