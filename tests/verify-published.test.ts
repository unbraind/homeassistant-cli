import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = path.resolve(import.meta.dirname, "../scripts/release/verify-published.mjs");

describe.skipIf(process.platform === "win32")("verify-published", () => {
  let folder: string;
  beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), "verify-published-")); });
  afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

  /** Put a fake program in front of PATH. */
  function fake(name: string, body: string): void {
    writeFileSync(path.join(folder, name), `#!/bin/sh\n${body}\n`);
    chmodSync(path.join(folder, name), 0o755);
  }
  /** Run the script with the fake programs. */
  const verify = (...args: string[]) => spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8", env: { ...process.env, PATH: `${folder}${path.delimiter}${process.env["PATH"]}` },
  });

  it("says what to do when npm does not serve the version yet", () => {
    fake("npm", "exit 1");
    const result = verify("--tag", "v2026.1.2", "--wait-seconds", "0");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("@unbrained/homeassistant-cli@2026.1.2 is not visible on the npm registry after 0 seconds");
    expect(result.stderr).toContain("run the failed job again later");
  });

  it("installs the visible version with npm and Bun", () => {
    fake("npm", 'case "$1" in view) echo \'"2026.1.2"\' ;; esac');
    for (const name of ["npx", "bunx"]) fake(name, "echo 2026.1.2");
    fake("bun", "exit 0");
    const result = verify("--tag", "v2026.1.2", "--wait-seconds", "0");
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, version: "2026.1.2", npx: true, bunx: true });
  });

  it.each([[], ["--tag", "2026.1.2"], ["--tag", "v2026.1.2", "--wait-seconds", "soon"]])("refuses the arguments %j", (...args) => {
    expect(verify(...args)).toMatchObject({ status: 2 });
  });
});
