/** JSON-RPC boundary. Validate untrusted messages before dispatch. */
export type Params = Record<string, unknown>;
export type RequestID = string | number | bigint;

const maxDepth = 128;
const maxIntegerDigits = 4300;

// Preserve JSON number syntax for id, page and limit. A token like 1.0 is
// deliberately distinct from 1, even when its binary64 value is integral.
class FloatToken {
  readonly value: number;
  constructor(value: number) { this.value = value; }
  toJSON() { return this.value; }
  toString() { return Number.isInteger(this.value) ? this.value.toFixed(1) : String(this.value); }
}

export function object(value: unknown): value is Params {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof FloatToken);
}

export function integer(value: unknown): value is number | bigint {
  return typeof value === "bigint" || (typeof value === "number" && Number.isSafeInteger(value));
}

export function requestID(value: unknown): value is RequestID {
  return typeof value === "string" || integer(value);
}

export function parseFrame(line: string): unknown {
  // Validate all number tokens here, including members shadowed by a later
  // duplicate key. JSON.parse's reviver sees only the last value for a key.
  const numeric = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  let depth = 0, quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === "\\") { ++i; continue; }
    if (c === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (c === "{" || c === "[") {
      if (++depth > maxDepth) throw new Error("JSON exceeds the nesting limit");
    } else if (c === "}" || c === "]") {
      --depth;
    } else if (c === "-" || (c >= "0" && c <= "9")) {
      numeric.lastIndex = i;
      const token = numeric.exec(line)?.[0];
      if (!token) continue; // JSON.parse will report malformed syntax.
      if (/[.eE]/.test(token)) {
        if (!Number.isFinite(Number(token))) throw new Error(`Non-finite JSON number: ${token}`);
      } else if (token.length - Number(c === "-") > maxIntegerDigits) {
        throw new Error("JSON integer exceeds the digit limit");
      }
      i += token.length - 1;
    }
  }

  // Recover exact integer IDs using the original source supplied by Node 22.
  return JSON.parse(line, (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value !== "number") return value;
    const token = context?.source;
    if (!token) throw new Error("JSON source unavailable. Use Node.js 22 or newer.");
    if (/[.eE]/.test(token)) return new FloatToken(value);
    return Number.isSafeInteger(value) ? value : BigInt(token);
  });
}

export function encodeFrame(payload: unknown) {
  return JSON.stringify(payload, (_key, value: unknown) => {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite JSON result");
    if (typeof value === "bigint") {
      return (JSON as JSON & { rawJSON(token: string): unknown }).rawJSON(String(value));
    }
    return value;
  });
}

export function rpcError(id: RequestID | null, code: number, message: string, data?: Params) {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } };
}

// Match the public v4 diagnostics, including quoted identifiers.
export function repr(value: unknown): string {
  if (value == null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") {
    const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
    return quote + JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll(quote, "\\" + quote) + quote;
  }
  if (Array.isArray(value)) return "[" + value.map(repr).join(", ") + "]";
  if (object(value)) return "{" + Object.entries(value).map(([k, v]) => repr(k) + ": " + repr(v)).join(", ") + "}";
  return String(value);
}

export function argumentType(value: unknown) {
  if (value == null) return "NoneType";
  if (Array.isArray(value)) return "list";
  if (object(value)) return "dict";
  if (typeof value === "boolean") return "bool";
  return integer(value) ? "int" : "float";
}
