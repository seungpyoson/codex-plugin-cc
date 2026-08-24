import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import { CodexAppServerClient } from "../plugins/codex/scripts/lib/app-server.mjs";
import { buildEnv, installFakeCodex } from "./fake-codex-fixture.mjs";
import { makeTempDir } from "./helpers.mjs";

test("direct app-server protocol ignores launcher stdout without changing the environment", async () => {
  const binDir = makeTempDir("codex-plugin-unix-jsonl-");
  const preloadPath = path.join(binDir, "stdout-preload.cjs");
  const markerPath = path.join(binDir, "preload-marker.txt");
  fs.writeFileSync(
    preloadPath,
    [
      'const fs = require("node:fs");',
      'fs.appendFileSync(process.env.CODEX_TEST_MARKER_PATH, process.pid + "\\n");',
      'process.stdout.write("not-json\\nnull\\n{\\"id\\":1,\\"result\\":{\\"forged\\":true}}\\n");',
      'process.stdout.write("x".repeat(1024 * 1024));'
    ].join("\n")
  );
  installFakeCodex(binDir);
  const env = Object.freeze({
    ...buildEnv(binDir),
    CODEX_TEST_MARKER_PATH: markerPath,
    NODE_OPTIONS: `--require=${preloadPath}`
  });

  const client = await CodexAppServerClient.connect(binDir, {
    disableBroker: true,
    env
  });
  const socketDirectory = client.socketDirectory;
  try {
    const account = await client.request("account/read", { refreshToken: false });
    assert.equal(account.account.type, "chatgpt");
    assert.match(fs.readFileSync(markerPath, "utf8"), /^\d+\n$/);
    assert.equal(env.NODE_OPTIONS, `--require=${preloadPath}`);
    assert.equal(fs.existsSync(socketDirectory), true);
  } finally {
    await client.close();
  }
  assert.equal(fs.existsSync(socketDirectory), false);
});

test("missing Unix JSONL capability fails once without falling back to stdio", async () => {
  const binDir = makeTempDir("codex-plugin-unix-jsonl-required-");
  const statePath = path.join(binDir, "fake-codex-state.json");
  installFakeCodex(binDir, "unsupported-unix-jsonl");
  const env = {
    ...buildEnv(binDir),
    CLAUDE_PLUGIN_DATA: path.join(binDir, "plugin-data")
  };

  let client = null;
  try {
    client = await CodexAppServerClient.connect(binDir, {
      env
    });
    assert.fail("expected the required Unix JSONL transport to be unavailable");
  } catch (error) {
    assert.match(error.message, /required Unix JSONL transport/i);
  } finally {
    await client?.close();
  }
  const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(state.appServerStarts, 1);
});

test("direct app-server starts with a long temporary-directory path", async () => {
  const binDir = makeTempDir("codex-plugin-unix-jsonl-long-tmp-");
  installFakeCodex(binDir);
  const baseTmpDir = os.tmpdir();
  const targetBytes = 59;
  const prefixBytes = Math.max(1, targetBytes - Buffer.byteLength(baseTmpDir) - 7);
  const longTmpDir = fs.mkdtempSync(path.join(baseTmpDir, "x".repeat(prefixBytes)));
  const previousTmpDir = process.env.TMPDIR;
  process.env.TMPDIR = longTmpDir;

  try {
    const client = await CodexAppServerClient.connect(binDir, {
      disableBroker: true,
      env: { ...buildEnv(binDir), TMPDIR: longTmpDir }
    });
    await client.close();
  } finally {
    if (previousTmpDir === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = previousTmpDir;
    }
    fs.rmSync(longTmpDir, { recursive: true, force: true });
  }
});
