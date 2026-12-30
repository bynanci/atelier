import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { uiExtension, uiMime, uiPage, uiStudio, uiWorks } from "./apps.js";
import { legacyVersions, modernVersions, resources, serverInfo } from "./catalog.js";
import type { Session } from "./server.js";
import type { Params } from "./wire.js";

/** Run the same deterministic conversation in memory and on an isolated stdio pipe. */
export function checkServer(dispatch: (line: string, session: Session) => string | null, smoke: boolean) {
  const session = { legacyUI: false };
  const frames: string[] = [], responses: string[] = [];
  const send = (line: string) => {
    frames.push(line);
    const reply = dispatch(line, session);
    if (reply === null) return null;
    responses.push(reply);
    return JSON.parse(reply);
  };
  const call = (method: string, params: Params = {}) => {
    const id = frames.length + 1;
    const reply = send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    assert.equal(reply.jsonrpc, "2.0");
    assert.equal(reply.id, id);
    return reply;
  };
  const capabilities = { extensions: { [uiExtension]: { mimeTypes: [uiMime] } } };
  const protocol = "io.modelcontextprotocol/protocolVersion";
  const modern = { _meta: { [protocol]: modernVersions[0], "io.modelcontextprotocol/clientCapabilities": capabilities } };
  const id = "kim-jeong-hui-sehando-1844";
  const page = { name: uiPage.name, arguments: { page: 48 } };

  const discover = call("server/discover").result;
  assert.deepEqual(discover.supportedVersions, modernVersions);
  assert.deepEqual(discover._meta["io.modelcontextprotocol/serverInfo"], serverInfo);
  for (const protocolVersion of legacyVersions) {
    assert.equal(call("initialize", { protocolVersion }).result.protocolVersion, protocolVersion);
  }
  assert.equal(send('{"jsonrpc":"2.0","method":"notifications/initialized"}'), null);
  assert.deepEqual(call("ping").result, {});
  for (const [method, field, count] of [
    ["tools/list", "tools", 4], ["resources/list", "resources", 7],
    ["resources/templates/list", "resourceTemplates", 5], ["prompts/list", "prompts", 3],
  ] as const) {
    const result = call(method).result;
    assert.equal(result[field].length, count);
    assert.equal(result.cacheScope, "public");
    assert.equal(result.ttlMs, 3_600_000);
  }
  for (const { uri } of resources) assert(call("resources/read", { uri }).result.contents[0].text.trim());
  for (const path of ["", "/tokens.css", "/tokens.dtcg.json", "/tactility.json"]) {
    const result = call("resources/read", { uri: "atelier://artwork/" + id + path }).result;
    assert(result.contents[0].text);
    assert.equal(result.cacheScope, "public");
  }
  assert.equal(call("resources/read", { uri: "atelier://artwork/../../etc/passwd" }).error.code, -32602);
  const query = { name: "atelier_query_canon", arguments: { limit: 10 } };
  const text = call("tools/call", query).result.content[0].text;
  assert.match(text, /capped from 10 to 3/);
  assert.equal(text.match(/^### /gm).length, 3);
  const tool = (name: string, args: Params) => call("tools/call", { name, arguments: args }).result.content[0].text;
  assert.match(tool("atelier_get_artwork", { id, format: "citation" }), /National Museum of Korea/);
  assert.match(tool("atelier_export_css_tokens", { id }), /--atelier-surface/);
  assert.match(tool("atelier_list_pairings", { emotion: "solitude_distance" }), /kim-jeong-hui/);
  for (const [name, field] of [
    ["atelier_spoken_mirror", "feeling"], ["atelier_visual_direction", "brief"], ["atelier_anti_slop_audit", "draft"],
  ]) {
    const result = call("prompts/get", { name, arguments: { [field]: "紅色方塊" } }).result;
    assert.match(result.messages[0].content.text, /紅色方塊/);
    assert(!("cacheScope" in result));
  }
  assert.equal(call("tools/list", { _meta: { [protocol]: "2099-01-01" } }).error.code, -32022);
  assert.equal(call("unknown").error.code, -32601);
  assert.equal(send("[]").error.code, -32600);
  for (const line of ["NaN", "1e999", "9".repeat(4301), "[".repeat(129) + "]".repeat(129)]) {
    assert.equal(send(line).error.code, -32700);
  }
  const large = "9".repeat(4300);
  send(`{"jsonrpc":"2.0","id":${large},"method":"ping"}`);
  assert.equal(responses.at(-1), `{"jsonrpc":"2.0","id":${large},"result":{}}`);

  assert.equal(call("server/discover", modern).result.cacheScope, "private");
  assert.equal(call("tools/list", modern).result.tools[4].name, uiPage.name);
  assert.equal(call("resources/list", modern).result.resources.length, 9);
  assert.equal(call("resources/templates/list", modern).result.resourceTemplates.length, 6);
  for (const uri of [uiStudio, "ui://atelier/palette/current", "ui://atelier/palette/" + id]) {
    const content = call("resources/read", { ...modern, uri }).result.contents[0];
    assert.equal(content.mimeType, uiMime);
    assert.match(content.text, /script-src 'sha256-/);
    assert.doesNotMatch(content.text, /%%(BOOT|SCRIPT_HASH|BRUSH_)/);
  }
  assert.equal(call("tools/call", { ...modern, ...query }).result._meta[uiWorks].length, 3);
  assert.equal(call("tools/call", page).error.code, -32602);
  call("initialize", { capabilities });
  assert(call("tools/call", page).result._meta[uiWorks][0].study);
  assert.equal(call("tools/list", { _meta: { [protocol]: modernVersions[0] } }).result.tools.length, 4);
  call("initialize", {});
  assert.equal(call("tools/call", page).error.code, -32602);

  if (smoke) {
    const input = frames.join("\n") + "\n";
    for (const stderr of ["pipe", "ignore"] as const) {
      const child = spawnSync(process.execPath, [process.argv[1]], {
        input, encoding: "utf8", timeout: 30_000, maxBuffer: 8 * 1024 * 1024, stdio: ["pipe", "pipe", stderr],
      });
      assert.equal(child.status, 0, child.stderr || child.error?.message);
      assert.equal(child.stdout, responses.join("\n") + "\n", "Unexpected JSON-RPC stdout");
    }
    console.log(`OK: Atelier MCP stdio smoke test passed (MCP Apps + text, ${frames.length} frames -> ${responses.length} pure JSON-RPC 2.0 stdout lines, zero stray bytes, exit 0).`);
  } else {
    console.log("OK: Atelier MCP server self-test passed (opt-in MCP Apps 2026-01-26 and text fallback) " +
      "(MCP 2026-07-28 server/discover, legacy initialize, 4 tools, 7 resources, " +
      "5 templates, 3 prompts, 6 cacheable methods, -32700/-32600/-32022/-32602/-32601 error handling).");
  }
}
