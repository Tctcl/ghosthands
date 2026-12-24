import { z } from "zod";
import { ACTIONS, camelCaseActionId, type RegisteredAction } from "./registry.js";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const SAFE_PATH_KEY = /^\/[A-Za-z0-9._/-]+$/;
const SAFE_VALUE = /^[A-Za-z0-9._/+:-]+$/;

function yamlKey(key: string): string {
  if (/^\d{3}$/.test(key)) return `'${key}'`;
  if (SAFE_PATH_KEY.test(key)) return key;
  return SAFE_KEY.test(key) ? key : JSON.stringify(key);
}

function yamlScalar(value: string | number | boolean | null): string {
  if (value === null) return "null";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === "") return '""';
  if (SAFE_VALUE.test(value) && value !== "true" && value !== "false" && value !== "null") return value;
  return JSON.stringify(value);
}

function emitYaml(value: JsonValue, indent: number): string[] {
  const pad = " ".repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    const lines: string[] = [];
    for (const item of value) {
      if (isPlainObject(item)) {
        const entries = Object.entries(item);
        if (entries.length === 0) {
          lines.push(`${pad}- {}`);
          continue;
        }
        const [firstKey, firstValue] = entries[0] ?? [];
        if (firstKey === undefined) continue;
        const rendered = renderEntry(firstKey, firstValue as JsonValue, indent + 2);
        lines.push(`${pad}- ${rendered[0]?.trimStart() ?? ""}`);
        lines.push(...rendered.slice(1));
        for (const [key, entryValue] of entries.slice(1)) {
          lines.push(...renderEntry(key, entryValue as JsonValue, indent + 2));
        }
      } else if (Array.isArray(item)) {
        const nested = emitYaml(item, indent + 2);
        lines.push(`${pad}-`);
        lines.push(...nested);
      } else {
        lines.push(`${pad}- ${yamlScalar(item)}`);
      }
    }
    return lines;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return [`${pad}{}`];
    const lines: string[] = [];
    for (const [key, entryValue] of entries) {
      lines.push(...renderEntry(key, entryValue as JsonValue, indent));
    }
    return lines;
  }
  return [`${pad}${yamlScalar(value)}`];
}

function renderEntry(key: string, value: JsonValue, indent: number): string[] {
  const pad = " ".repeat(indent);
  const prefix = `${pad}${yamlKey(key)}:`;
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${prefix} []`];
    if (value.every((item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")) {
      return [`${prefix} [${value.map((item) => yamlScalar(item)).join(", ")}]`];
    }
    return [prefix, ...emitYaml(value, indent + 2)];
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return [`${prefix} {}`];
    return [prefix, ...emitYaml(value, indent + 2)];
  }
  return [`${prefix} ${yamlScalar(value)}`];
}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema) as Record<string, unknown>;
  const copy = { ...raw };
  delete copy["$schema"];
  return copy;
}

function toJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (isPlainObject(value)) {
    const out: Record<string, JsonValue> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) out[key] = toJsonValue(entry);
    }
    return out;
  }
  return String(value);
}

function queryParameters(action: RegisteredAction): JsonValue[] {
  const schema = jsonSchema(action.input);
  const properties = isPlainObject(schema["properties"]) ? schema["properties"] : {};
  const required = Array.isArray(schema["required"]) ? schema["required"].map(String) : [];
  const params: JsonValue[] = [{ $ref: "#/components/parameters/AgentHeader" }];
  for (const [name, property] of Object.entries(properties)) {
    const prop = isPlainObject(property) ? property : {};
    const description = typeof prop["description"] === "string" ? prop["description"] : undefined;
    params.push({
      name,
      in: "query",
      required: required.includes(name),
      ...(description === undefined ? {} : { description }),
      schema: toJsonValue(prop),
    });
  }
  return params;
}

function successResponse(action: RegisteredAction): JsonValue {
  if (action.id === "screenshot") {
    return {
      description: "The screenshot image.",
      headers: {
        "X-Screen-Width": { description: "Screenshot width in pixels.", schema: { type: "integer" } },
        "X-Screen-Height": { description: "Screenshot height in pixels.", schema: { type: "integer" } },
        "X-Ghosthands-Warning": {
          description: "Present when the focused app blocks screenshots.",
          schema: { type: "string" },
        },
      },
      content: { "image/jpeg": { schema: { type: "string", format: "binary" } } },
    };
  }
  if (action.id === "camera_picture") {
    return {
      description: "The camera picture.",
      headers: {
        "X-Screen-Width": { description: "Picture width in pixels.", schema: { type: "integer" } },
        "X-Screen-Height": { description: "Picture height in pixels.", schema: { type: "integer" } },
      },
      content: { "image/jpeg": { schema: { type: "string", format: "binary" } } },
    };
  }
  if (action.id === "listen") {
    return {
      description: "The recorded sound, 16 kHz mono.",
      content: { "audio/wav": { schema: { type: "string", format: "binary" } } },
    };
  }
  return {
    description: action.output,
    content: {
      "application/json": {
        schema: { type: "object", description: action.output },
      },
    },
  };
}

function operationFor(action: RegisteredAction): JsonValue {
  const operation: Record<string, JsonValue> = {
    operationId: camelCaseActionId(action.id),
    summary: action.title,
    description: action.description,
    tags: [action.permission],
  };
  if (action.http.method === "GET") {
    operation["parameters"] = queryParameters(action);
  } else {
    const schema = jsonSchema(action.input);
    const hasProperties = isPlainObject(schema["properties"]) && Object.keys(schema["properties"]).length > 0;
    operation["parameters"] = [{ $ref: "#/components/parameters/AgentHeader" }];
    if (hasProperties) {
      operation["requestBody"] = {
        required: true,
        content: { "application/json": { schema: toJsonValue(schema) } },
      };
    }
  }
  operation["responses"] = {
    "200": successResponse(action),
    "400": { $ref: "#/components/responses/BadRequest" },
    "401": { $ref: "#/components/responses/Unauthorized" },
    "403": { $ref: "#/components/responses/Forbidden" },
    "409": { $ref: "#/components/responses/Conflict" },
    "500": { $ref: "#/components/responses/ServerError" },
  };
  return operation;
}

/** Builds the OpenAPI 3.1 document from the shared action registry. */
export function renderOpenApi(): string {
  const paths: Record<string, Record<string, JsonValue>> = {};
  for (const action of ACTIONS) {
    const path = paths[action.http.path] ?? {};
    path[action.http.method.toLowerCase()] = operationFor(action);
    paths[action.http.path] = path;
  }
  const document: Record<string, JsonValue> = {
    openapi: "3.1.0",
    info: {
      title: "Ghosthands script API",
      version: "1.0.0",
      description:
        "A plain HTTP API next to the MCP endpoint, for scripts written by agents or people. " +
        "It listens on 127.0.0.1 only and uses the same token as MCP. Every call goes through the " +
        "same hub as the MCP tools, so permission prompts, cursors, pause, user-input holds, the per " +
        "device+display action lock, wake and the action log apply. The X-Ghosthands-Agent header names " +
        "the caller; each name gets its own colour, prompts, cursor and activity entries. Errors are JSON " +
        "objects with an error message. Status codes: 400 bad input, 401 missing or invalid token, 403 wrong " +
        "Host or browser Origin, 404 unknown route, 405 wrong method, 409 paused, denied, held by user, " +
        "needs_user or permission pending, 500 other errors.",
    },
    servers: [
      {
        url: "http://127.0.0.1:47110",
        description: "Default local address (set GHOSTHANDS_MCP_PORT to change the port).",
      },
    ],
    security: [{ bearerAuth: [] }],
    paths: toJsonValue(paths),
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description:
            "A token shown in the Agents panel in Ghosthands, either the shared token or a named token. One token covers MCP and the script API.",
        },
      },
      parameters: {
        AgentHeader: {
          name: "X-Ghosthands-Agent",
          in: "header",
          required: false,
          description:
            "Caller name. Lowercased to a slug of a-z, 0-9 and hyphens, at most 32 characters. Each name is its own agent identity with a colour, prompts and activity. Defaults to script.",
          schema: { type: "string", default: "script", maxLength: 64 },
        },
      },
      responses: {
        BadRequest: {
          description: "The query or JSON body is invalid.",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        Unauthorized: {
          description: "The bearer token is missing or not valid.",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        Forbidden: {
          description: "The Host is not 127.0.0.1 or localhost, or the request came from a web page Origin.",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        Conflict: {
          description:
            "Ghosthands is paused, the user denied permission, the permission prompt is still pending, the action needs a user click, or the user is using the device (held by user).",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        ServerError: {
          description: "Another hub or device error.",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          additionalProperties: false,
          properties: { error: { type: "string" } },
        },
      },
    },
  };
  return [...emitYaml(toJsonValue(document), 0), ""].join("\n");
}
