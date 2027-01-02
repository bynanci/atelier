/** JSON-RPC boundary. Validate untrusted messages before dispatch. */
import { randomBytes } from 'node:crypto'

export type Params = Record<string, unknown>;
export type RequestID = string | number | bigint;

type JsonReviver = (this: unknown, key: string, value: unknown, context?: { source?: string }) => unknown;
const parseJson = JSON.parse as (text: string, reviver?: JsonReviver) => unknown;

const maxDepth = 128;
const maxIntegerDigits = 4300;
const hasSourceContext = (() => {
  let source: string | undefined;
  parseJson("0", (_: string, value: unknown, context?: { source?: string }) => {
    source = context?.source;
    return value;
  });
  return source === "0";
})();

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
  const numbers: { start: number; end: number; token: string }[] = [];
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
      if (!hasSourceContext) numbers.push({ start: i, end: i + token.length, token });
      i += token.length - 1;
    }
  }

  if (hasSourceContext) return parseJson(line, (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value !== "number") return value;
    const token = context?.source;
    if (!token) throw new Error("JSON source unavailable");
    if (/[.eE]/.test(token)) return new FloatToken(value);
    return Number.isSafeInteger(value) ? value : BigInt(token);
  });

  // Validate before rewriting so a leading zero or an unquoted numeric key
  // cannot become valid JSON when its number is replaced by a string.
  if (!numbers.length) return JSON.parse(line);
  JSON.parse(line);
  // JSON.parse's reviver source context is unavailable in Node 18. Replace
  // numeric tokens with private sentinels, then restore their exact syntax.
  // The random marker cannot collide with attacker-controlled request text.
  const marker = `\u0000atelier-json-number:${randomBytes(16).toString('hex')}:`;
  let rewritten = "";
  let cursor = 0;
  for (let index = 0; index < numbers.length; index++) {
    const number = numbers[index];
    rewritten += line.slice(cursor, number.start) + JSON.stringify(marker + index);
    cursor = number.end;
  }
  rewritten += line.slice(cursor);
  const parsed = JSON.parse(rewritten);
  const restore = (value: unknown): unknown => {
    if (typeof value === "string" && value.startsWith(marker)) {
      const suffix = value.slice(marker.length);
      if (/^(?:0|[1-9]\d*)$/.test(suffix)) {
        const number = numbers[Number(suffix)];
        if (number && marker + Number(suffix) === value) {
          if (/[.eE]/.test(number.token)) return new FloatToken(Number(number.token));
          const integerValue = Number(number.token);
          return Number.isSafeInteger(integerValue) ? integerValue : BigInt(number.token);
        }
      }
    }
    if (Array.isArray(value)) return value.map(restore);
    if (object(value)) {
      for (const [key, item] of Object.entries(value)) {
        Object.defineProperty(value, key, { value: restore(item), enumerable: true, writable: true, configurable: true });
      }
    }
    return value;
  };
  return restore(parsed);
}

export function encodeFrame(payload: unknown) {
  const rawJSON = (JSON as JSON & { rawJSON?: (token: string) => unknown }).rawJSON;
  let bigintMarker: string | undefined;
  const pending = new Map<string, string>();
  const serialized = JSON.stringify(payload, (_key, value: unknown) => {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite JSON result");
    if (typeof value === "bigint") {
      if (rawJSON) return rawJSON(String(value));
      bigintMarker ??= `__atelier_raw_bigint_${randomBytes(16).toString('hex')}_`;
      const marker = bigintMarker + pending.size + "__";
      pending.set(JSON.stringify(marker), String(value));
      return marker;
    }
    return value;
  });
  let output = serialized;
  for (const [marker, digits] of pending) output = output.replace(marker, digits);
  return output;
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
