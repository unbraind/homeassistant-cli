#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Read the value that follows an option. */
function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const tag = option("--tag");
// npm accepts a version and processes it for several minutes before anybody can install it.
const waitSeconds = Number(option("--wait-seconds") ?? 900);
if (!tag?.startsWith("v") || !(waitSeconds >= 0)) {
  console.error("Usage: node scripts/release/verify-published.mjs --tag vYYYY.M.D[-N] [--wait-seconds N]");
  process.exit(2);
}

const version = tag.slice(1);
const packageName = "@unbrained/homeassistant-cli";

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit" });
  if (result.error) throw new Error(`${command} failed to start: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed\n${result.stderr ?? ""}`);
  }
  return (result.stdout ?? "").trim();
}

/** Wait until the registry serves the version. */
function waitForRegistry() {
  const sleepState = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    // --prefer-online asks the registry again instead of repeating an answer from the cache.
    const result = spawnSync("npm", ["view", `${packageName}@${version}`, "version", "--json", "--prefer-online"], { encoding: "utf8" });
    if (result.status === 0) {
      try {
        if (JSON.parse(result.stdout) === version) return;
      } catch {
        // Registry error pages and transient empty responses are retried below.
      }
    }
    if (Date.now() >= deadline) break;
    Atomics.wait(sleepState, 0, 0, 10_000);
  }
  throw new Error(`${packageName}@${version} is not visible on the npm registry after ${waitSeconds} seconds. `
    + "If npm accepted it, run the failed job again later: a version that exists is not published twice.");
}

function main() {
  const npmDir = mkdtempSync(path.join(tmpdir(), "hassio-npm-published-"));
  const bunDir = mkdtempSync(path.join(tmpdir(), "hassio-bun-published-"));
  try {
    waitForRegistry();
    writeFileSync(path.join(npmDir, "package.json"), JSON.stringify({ private: true }));
    run("npm", ["install", "--ignore-scripts", `${packageName}@${version}`], npmDir);
    const npxVersion = run("npx", ["--yes", "--no-install", "homeassistant-cli", "--version"], npmDir, true);
    if (npxVersion !== version) throw new Error(`npx returned ${npxVersion}; expected ${version}.`);

    writeFileSync(path.join(bunDir, "package.json"), JSON.stringify({ private: true }));
    run("bun", ["add", `${packageName}@${version}`], bunDir);
    const bunxVersion = run("bunx", ["homeassistant-cli", "--version"], bunDir, true);
    if (bunxVersion !== version) throw new Error(`bunx returned ${bunxVersion}; expected ${version}.`);
    console.log(JSON.stringify({ ok: true, package: packageName, version, npm: true, npx: true, bun: true, bunx: true }, null, 2));
  } finally {
    rmSync(npmDir, { recursive: true, force: true });
    rmSync(bunDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
