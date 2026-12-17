import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const repo = resolve(".");
const published = [
  "## 2026.8.10 - 2026-08-10",
  "",
  "### Fixed",
  "",
  "- Non-interactive setup wizard corrupts structured stdout ([hac-8h2c](https://github.com/unbraind/homeassistant-cli/blob/master/.agents/pm/issues/hac-8h2c.toon))",
  "",
].join("\n");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Build a self-contained repository with one published section and the real pending item. */
function fixture() {
  const temp = mkdtempSync(join(tmpdir(), "hac-changelog-test-"));
  roots.push(temp);
  const cwd = join(temp, "repo");
  const home = join(temp, "home");
  const tracker = join(cwd, ".agents", "pm");
  const env = {
    ...process.env,
    HOME: home,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Release fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.com",
    GIT_COMMITTER_NAME: "Release fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.com",
    PM_PATH: tracker,
    PM_TELEMETRY_DISABLED: "1",
    PM_SENTRY_DISABLED: "1",
    TMPDIR: temp,
    NPM_CONFIG_USERCONFIG: "/dev/null",
    TZ: "UTC",
  };

  /** Run a release or Git command in the fixture. */
  function run(command: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
    return execFileSync(command, args, { cwd, env: { ...env, ...extraEnv }, encoding: "utf8" }).trim();
  }

  mkdirSync(home);
  mkdirSync(join(tracker, "issues"), { recursive: true });
  mkdirSync(join(tracker, "schema"));
  mkdirSync(join(cwd, "scripts", "release"), { recursive: true });
  for (const path of [
    "scripts/release/auto-release.mjs",
    ".agents/pm/settings.json",
    ".agents/pm/schema/fields.json",
    ".agents/pm/schema/statuses.json",
    ".agents/pm/schema/types.json",
    ".agents/pm/schema/workflows.json",
    ".agents/pm/issues/hac-8h2c.toon",
  ]) {
    copyFileSync(join(repo, path), join(cwd, path));
  }
  symlinkSync(join(repo, "node_modules"), join(cwd, "node_modules"), "dir");
  const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
  // The aggregate gates run in CI. Capture the actual preview at their entry point.
  pkg.scripts["release:verify"] = "node capture-preview.mjs";
  pkg.scripts["release:dry-run"] = "node -e 'console.log(\"fixture reached package smoke\")'";
  writeFileSync(join(cwd, "capture-preview.mjs"), `
    import { copyFileSync, readdirSync } from "node:fs";
    import { tmpdir } from "node:os";
    import { join } from "node:path";
    const dir = readdirSync(tmpdir()).find((name) => name.startsWith("homeassistant-cli-release-"));
    copyFileSync(join(tmpdir(), dir, "CHANGELOG.md"), join(tmpdir(), "preview.md"));
  `);
  writeFileSync(join(cwd, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(cwd, "CHANGELOG.md"), `# Changelog\n\n${published}`);
  writeFileSync(join(cwd, ".gitignore"), "node_modules\n.agents/pm/runtime\n.agents/pm/locks\n.agents/pm/search\n");
  run("git", ["init", "-q"]);
  run("git", ["add", ".gitignore", ".agents/pm", "CHANGELOG.md", "capture-preview.mjs", "package.json", "scripts"]);
  run("git", ["commit", "-qm", "chore(release): v2026.8.10"], {
    GIT_AUTHOR_DATE: "2026-08-10T23:59:00Z",
    GIT_COMMITTER_DATE: "2026-08-10T23:59:00Z",
  });
  run("git", ["update-ref", "refs/tags/v2026.8.10", "HEAD"]);
  return { cwd, temp, run };
}

describe("release changelog generation", () => {
  it("prepares a dated Auto Release preview with the pending fix and the original published bytes", () => {
    const { cwd, temp, run } = fixture();
    copyFileSync(join(repo, ".agents/pm/issues/hac-6p17.toon"), join(cwd, ".agents/pm/issues/hac-6p17.toon"));
    writeFileSync(join(cwd, "eligible.txt"), "A package change\n");
    run("git", ["add", ".agents/pm/issues/hac-6p17.toon", "eligible.txt"]);
    run("git", ["commit", "-qm", "fix: include the pending proxy fix"]);
    const head = run("git", ["rev-parse", "HEAD"]);
    const result = JSON.parse(run(process.execPath, ["scripts/release/auto-release.mjs", "--dry-run", "--json"]));
    expect(result).toMatchObject({ ok: true, skipped: false, dry_run: true, pushed: false });
    const date = result.target_version.split(".").map((part: string) => part.padStart(2, "0")).join("-");
    const preview = readFileSync(join(temp, "preview.md"), "utf8");
    const publishedStart = preview.indexOf("## 2026.8.10 - 2026-08-10");
    expect(publishedStart).toBeGreaterThan(0);
    const candidate = preview.slice(0, publishedStart);
    expect(candidate.split("\n")).toContain(`## ${result.target_version} - ${date}`);
    expect(candidate).toContain("[hac-6p17]");
    expect(preview.slice(publishedStart)).toBe(published);
    expect(run("git", ["status", "--porcelain"])).toBe("");
    expect(run("git", ["rev-parse", "HEAD"])).toBe(head);
    expect(run("git", ["tag", "--list"])).toBe("v2026.8.10");
  }, 60_000);

  it("skips a tagged tree without eligible changes before invoking the generator", () => {
    const { run, temp } = fixture();
    const result = JSON.parse(run(process.execPath, ["scripts/release/auto-release.mjs", "--dry-run", "--json"]));
    expect(result).toMatchObject({ ok: true, skipped: true, reason: "no_changes_since_last_tag" });
    expect(existsSync(join(temp, "preview.md"))).toBe(false);
  });

  it("checks a prepared same-day candidate through the npm and Bun commands", () => {
    const { cwd, run } = fixture();
    copyFileSync(join(repo, ".agents/pm/issues/hac-6p17.toon"), join(cwd, ".agents/pm/issues/hac-6p17.toon"));
    run("git", ["add", ".agents/pm/issues/hac-6p17.toon"]);
    run("git", ["commit", "-qm", "fix: add the pending item"]);
    const path = join(cwd, "package.json");
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    pkg.version = "2026.12.17-2";
    writeFileSync(path, JSON.stringify(pkg));
    run("npm", ["run", "--silent", "changelog:pm"]);
    const changelog = readFileSync(join(cwd, "CHANGELOG.md"), "utf8");
    expect(changelog).toContain("\n## 2026.12.17-2 - 2026-12-17\n");
    expect(changelog).toContain("[hac-6p17]");
    expect(changelog.endsWith(published)).toBe(true);
    run("bun", ["run", "changelog:pm:check", "--check-pending"]);

    run("git", ["add", "package.json", "CHANGELOG.md"]);
    run("git", ["commit", "-qm", "chore(release): v2026.12.17-2"], {
      GIT_AUTHOR_DATE: "2026-12-17T12:00:00Z",
      GIT_COMMITTER_DATE: "2026-12-17T12:00:00Z",
    });
    run("git", ["update-ref", "refs/tags/v2026.12.17-2", "HEAD"]);
    run("bun", ["run", "changelog:pm:check", "--check-pending"]);
    expect(readFileSync(join(cwd, "CHANGELOG.md"), "utf8")).toBe(changelog);
  }, 60_000);
});
