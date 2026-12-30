/** Atelier read-only JSON-RPC 2.0 stdio server for Node.js 18+. */
import { once } from "node:events";
import { createInterface } from "node:readline";
import { loadCanon } from "../cli/query.js";
import {
  acceptsUI, appHTML, appTools, appWork, uiAssets, uiExtension, uiMeta, uiMime, uiPage,
  uiResources, uiTemplate, uiWorks,
} from "./apps.js";
import { callTool, readResource, serverMeta } from "./calls.js";
import { instructions, legacyVersions, modernVersions, prompts, resources, resourceTemplates, serverInfo, tools } from "./catalog.js";
import { buildPrompt } from "./prompts.js";
import { encodeFrame, object, type Params, parseFrame, repr, requestID, rpcError } from "./wire.js";
import { checkServer } from "./checks.js";

export { instructions, prompts, resources, resourceTemplates, serverInfo, tools } from "./catalog.js";
export { bundlePromptText } from "./prompts.js";

const clientCaps = "io.modelcontextprotocol/clientCapabilities";
const protocol = "io.modelcontextprotocol/protocolVersion";
export interface Session { legacyUI: boolean }

export function handleRequest(message: unknown, session?: Session) {
  if (!object(message)) return rpcError(null, -32600, "Invalid Request: JSON-RPC message must be an object.");
  if (message.jsonrpc !== "2.0") return rpcError(null, -32600, "Invalid Request: 'jsonrpc' must be '2.0'.");
  const { id, method, params = {} } = message;
  if (id !== undefined && !requestID(id)) {
    return rpcError(null, -32600, "Invalid Request: 'id' must be a string or integer (must not be null).");
  }
  if (typeof method !== "string" || !method) {
    return rpcError(id ?? null, -32600, "Invalid Request: 'method' must be a non-empty string.");
  }
  // Notifications neither emit output nor change connection state.
  if (id === undefined) return null;
  const invalid = (why: string, data?: Params) => rpcError(id, -32602, why, data);
  const success = (result: Params) => ({ jsonrpc: "2.0", id, result });
  const complete = (data: Params) => success({ resultType: "complete", ...data, _meta: serverMeta() });
  const cached = (data: Params, privateScope: boolean) =>
    complete({ ...data, ttlMs: 3_600_000, cacheScope: privateScope ? "private" : "public" });

  if (!object(params)) return invalid("Invalid params: expected an object.");
  const { _meta: meta = {} } = params;
  if (!object(meta)) return invalid("Invalid params._meta: expected an object.");
  const { [clientCaps]: capabilities = {}, [protocol]: requested } = meta;
  if (!object(capabilities)) return invalid(`Invalid params._meta['${clientCaps}']: expected an object.`);
  if (requested !== undefined) {
    if (typeof requested !== "string") return invalid(`Invalid params._meta['${protocol}']: expected a string.`);
    if (!modernVersions.includes(requested)) {
      return rpcError(id, -32022, `Unsupported protocol version: ${requested}`, { supported: modernVersions, requested });
    }
  }

  // Only legacy initialize stores an opt-in on the pipe. Modern metadata
  // always describes a single request. Discovery resets any previous legacy UI.
  const handshake = method === "initialize" || method === "server/discover";
  const modern = clientCaps in meta || protocol in meta;
  const caps = handshake && "capabilities" in params ? params.capabilities : capabilities;
  const optedIn = session && !handshake && !modern ? session.legacyUI : object(caps) && acceptsUI(caps);
  const files = optedIn ? uiAssets() : null;
  const ui = files !== null;
  if (session && handshake) session.legacyUI = method === "initialize" && ui;
  const serverCapabilities = {
    tools: {}, resources: {}, prompts: {},
    ...(ui ? { extensions: { [uiExtension]: { mimeTypes: [uiMime] } } } : {}),
  };

  switch (method) {
    case "server/discover":
      return cached({ supportedVersions: modernVersions, capabilities: serverCapabilities, instructions }, ui);
    case "initialize": {
      const req = params.protocolVersion;
      const protocolVersion = typeof req === "string" && legacyVersions.includes(req) ? req : legacyVersions[0];
      return success({ protocolVersion, capabilities: serverCapabilities, serverInfo, instructions });
    }
    case "ping":
      return success({});
    case "tools/list":
      return cached({ tools: ui ? appTools : tools }, ui);
    case "tools/call": {
      const { name, arguments: args = {} } = params;
      if (ui && name === uiPage.name) {
        if (!object(args) || Object.keys(args).length !== 1 || typeof args.page !== "number" ||
            !Number.isInteger(args.page) || args.page < 1 || args.page > 48) {
          return invalid("Expected a single public page number (1–48).");
        }
        const item = loadCanon()[args.page - 1];
        return success({ content: [], _meta: { [uiWorks]: [appWork(item)] } });
      }
      const tool = tools.find(t => t.name === name);
      if (!tool) return invalid(`Invalid params: unknown tool ${repr(name)}.`);
      if (!object(args)) return invalid("Invalid params: 'arguments' must be an object.");
      return success(callTool(tool, args, ui));
    }
    case "resources/list":
      return cached({ resources: ui ? [...resources, ...uiResources] : resources }, ui);
    case "resources/templates/list":
      return cached({ resourceTemplates: ui ? [...resourceTemplates, uiTemplate] : resourceTemplates }, ui);
    case "resources/read": {
      const { uri = null } = params;
      if (typeof uri !== "string" || !uri) return invalid("Invalid params: 'uri' must be a non-empty string.", { uri });
      const html = files && uri.startsWith("ui://") ? appHTML(uri, files) : null;
      const loaded = html ? { text: html, mimeType: uiMime, _meta: uiMeta } : readResource(uri);
      if (!loaded) return invalid(`Resource not found or invalid URI: ${repr(uri)}`, { uri });
      return cached({ contents: [{ uri, ...loaded }] }, loaded.mimeType === uiMime);
    }
    case "prompts/list":
      return cached({ prompts }, false);
    case "prompts/get": {
      const { name, arguments: args = {} } = params;
      const prompt = prompts.find(p => p.name === name);
      if (!prompt) return invalid(`Invalid params: unknown prompt ${repr(name)}.`);
      if (!object(args)) return invalid("Invalid params: 'arguments' must be an object.");
      const result = buildPrompt(prompt, args);
      if ("error" in result) return invalid(`Invalid params: ${result.error}`);
      return complete({
        description: prompt.description,
        messages: [{ role: "user", content: { type: "text", text: result.text } }],
      });
    }
    default:
      return rpcError(id, -32601, `Method not found: ${repr(method)}`);
  }
}

export function processFrame(raw: string, session: Session): string | null {
  const line = raw.trim();
  if (!line) return null;
  let message: unknown;
  try {
    message = parseFrame(line);
  } catch (e) {
    // A native parser diagnostic can contain a private excerpt of the input.
    const reason = e instanceof Error && !(e instanceof SyntaxError) ? e.message : "invalid JSON";
    return encodeFrame(rpcError(null, -32700, `Parse error: ${reason}`));
  }
  try {
    const response = handleRequest(message, session);
    return response && encodeFrame(response);
  } catch (e) {
    console.error("[atelier-mcp] Internal error:", e);
    if (object(message) && requestID(message.id)) {
      return encodeFrame(rpcError(message.id, -32603, "Internal server error."));
    }
    return null;
  }
}

export async function main(args: string[]): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    console.log("Atelier read-only dual-era MCP server on stdio.\n" +
      "  --self-test         Run in-process JSON-RPC tests.\n" +
      "  --stdio-smoke-test  Verify MCP Apps and text-only JSON-RPC stdout in a subprocess.");
    return 0;
  }
  if (args.some(flag => !["--self-test", "--stdio-smoke-test"].includes(flag))) {
    console.error("usage: atelier_mcp.mjs [-h] [--self-test] [--stdio-smoke-test]");
    return 2;
  }
  if (args.length) {
    if (args.includes("--self-test")) checkServer(processFrame, false);
    if (args.includes("--stdio-smoke-test")) checkServer(processFrame, true);
    return 0;
  }

  const session = { legacyUI: false };
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  for await (const line of lines) {
    const output = processFrame(line, session);
    if (output !== null && !process.stdout.write(output + "\n")) await once(process.stdout, "drain");
  }
  return 0;
}
