import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { tools, command } from "../src/tools.js";
import { call, open, seal } from "../src/bridge.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("strict schemas do not expose endpoints, arbitrary operations or approval overrides", () => {
  assert.throws(() => command("get_inbox", { host: "example.org" }));
  assert.throws(() => command("update_app_settings", {}));
  assert.throws(() =>
    command("delete_tasks", {
      request_id: "test1234",
      task_ids: [randomUUID()],
      confirm: true,
    }),
  );
  assert.throws(() =>
    command("create_tasks", { items: [{ day: null, title: "write" }] }),
  );
  assert.throws(() =>
    command("list_tasks", { from: "2026-02-29", to: "2026-03-01" }),
  );
  assert.throws(() =>
    command("start_focus", { minutes: 181, request_id: "test1234" }),
  );
  assert.throws(() =>
    command("update_subtasks", {
      task_id: randomUUID(),
      request_id: "test1234",
      note_edits: [{ op: "clear_notes" }],
    }),
  );
});
test("preview must be a validated task operation", () => {
  const args = {
    request_id: "test1234",
    items: [{ title: "demo", day: null }],
  };
  assert.deepEqual(
    command("preview_changes", { operation: "create_tasks", arguments: args }),
    { name: "create_tasks", args, dry: true },
  );
  for (const op of [
    "preview_changes",
    "get_task",
    "start_focus",
    "undo_changes",
    "create_tasks",
  ])
    assert.throws(() =>
      command("preview_changes", { operation: op, arguments: {} }),
    );
});
test("local channel checks request, response, direction, key and fresh challenge", async () => {
  const key = randomBytes(32),
    challenge = randomUUID(),
    id = randomUUID();
  const server = createServer((s) => {
    s.write(challenge + "\n");
    let line = "";
    s.on("data", (chunk) => {
      line += chunk.toString();
      if (!line.endsWith("\n")) return;
      const [profile, payload] = line.trim().split(".");
      assert.equal(id, profile);
      assert.throws(() => open(key, "response:" + challenge, payload));
      assert.throws(() => open(key, "request:" + randomUUID(), payload));
      assert.throws(() =>
        open(randomBytes(32), "request:" + challenge, payload),
      );
      assert.equal(
        open(key, "request:" + challenge, payload).name,
        "get_capabilities",
      );
      s.end(seal(key, "response:" + challenge, { ok: true }) + "\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const result = await call(
      id + "." + key.toString("base64"),
      command("get_capabilities", {}),
      (server.address() as AddressInfo).port,
    );
    assert.deepEqual(result, { ok: true });
  } finally {
    server.close();
  }
});
test("stdio lists all tools and reports missing credentials as errors", async () => {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", "src/main.ts"],
    env: { FLOWTIME_PAIRING_KEY: "invalid" },
  });
  try {
    await client.connect(transport);
    const list = await client.listTools();
    assert.equal(list.tools.length, 25);
    for (const spec of list.tools)
      assert.equal(
        spec.annotations?.readOnlyHint,
        !tools.get(spec.name)?.write,
      );
    const reply = await client.callTool({
      name: "get_capabilities",
      arguments: {},
    });
    assert.equal(reply.isError, true);
  } finally {
    await client.close();
  }
});
