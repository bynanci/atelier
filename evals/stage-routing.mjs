// Opt-in only. No answers, rubrics or scores in the provider working directories.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const config = parse(readFileSync("promptfoo.yaml", "utf8"));
const hosts = new Map([
  ["anthropic:claude-agent-sdk", ["claude", ".claude"]],
  ["openai:codex-sdk", ["codex", ".agents"]],
  ["opencode:sdk", ["opencode", ".opencode"]],
]);
assert.deepEqual(config.providers.map((p) => p.id), [...hosts.keys()]);
for (const {id, config: {working_dir: cwd}} of config.providers) {
  const [host, directory] = hosts.get(id);
  assert.equal(cwd, ".routing/" + host);
  const dest = cwd + "/" + directory + "/skills";
  mkdirSync(dest, {recursive: true});
  cpSync("../skills/atelier", dest + "/atelier", {
    recursive: true, filter: src => !src.includes("__pycache__") && !src.endsWith(".pyc"),
  });
}
if (process.argv.includes("--check")) {
  // Exercise the installed matchers with both traces. Never instantiate an agent.
  process.env.PROMPTFOO_DISABLE_TELEMETRY = "1";
  process.env.PROMPTFOO_DISABLE_UPDATE = "1";
  const { default: promptfoo } = await import("promptfoo");
  for (const {assert: [assertion], vars} of config.tests) {
    assert.equal(assertion.value, "atelier");
    assert.ok(["skill-used", "not-skill-used"].includes(assertion.type));
    for (const called of [true, false]) {
      const skillCalls = called ? [{name: "atelier", source: "tool"}] : [];
      const result = await promptfoo.assertions.runAssertion({
        assertion, test: {}, prompt: vars.passage,
        providerResponse: {output: "atelier", metadata: {skillCalls}},
      });
      assert.equal(result.pass, called === (assertion.type === "skill-used"), result.reason);
    }
  }
  console.log(config.tests.length + " routing cases checked with present and absent synthetic calls.");
}
