import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CodexAppServerClient } from "../plugins/codex/scripts/lib/app-server.mjs";
import { buildEnv, installFakeCodex } from "./fake-codex-fixture.mjs";
import { makeTempDir } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("direct app-server accepts an ANSI-wrapped initialize response", async () => {
  const binDir = makeTempDir();
  installFakeCodex(binDir, "ansi-initialize");

  const client = await CodexAppServerClient.connect(ROOT, {
    disableBroker: true,
    env: buildEnv(binDir)
  });

  try {
    const result = await client.request("account/read", {});
    assert.equal(result.account.email, "test@example.com");
  } finally {
    await client.close();
  }
});

test("direct app-server tolerates non-JSON output after initialization", async () => {
  const binDir = makeTempDir();
  installFakeCodex(binDir, "post-init-noise");

  const client = await CodexAppServerClient.connect(ROOT, {
    disableBroker: true,
    env: buildEnv(binDir)
  });

  try {
    const result = await client.request("account/read", {});
    assert.equal(result.account.email, "test@example.com");
  } finally {
    await client.close();
  }
});

test("direct app-server rejects a non-JSON diagnostic before initialization", async () => {
  const binDir = makeTempDir();
  installFakeCodex(binDir, "pre-init-diagnostic");

  await assert.rejects(
    CodexAppServerClient.connect(ROOT, {
      disableBroker: true,
      env: buildEnv(binDir)
    }),
    (error) => {
      assert.match(error.message, /Failed to parse codex app-server JSONL/);
      assert.equal(error.data?.line, "fatal wrapper diagnostic");
      return true;
    }
  );
});

test("direct app-server rejects malformed JSON-shaped output after initialization", async () => {
  const binDir = makeTempDir();
  installFakeCodex(binDir, "post-init-malformed-json");

  const client = await CodexAppServerClient.connect(ROOT, {
    disableBroker: true,
    env: buildEnv(binDir)
  });

  try {
    await assert.rejects(client.request("account/read", {}), /Failed to parse codex app-server JSONL/);
  } finally {
    await client.close();
  }
});
