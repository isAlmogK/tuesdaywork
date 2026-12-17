import type { StandardSchemaWithJSON } from "@modelcontextprotocol/server";

type Json = Record<string, unknown>;

/**
 * Advertises a JSON Schema without validating against it. runAction validates with Zod and returns
 * Tuesday's fix-it messages, which are clearer than a JSON Schema validator's.
 */
export function jsonSchemaOnly(schema: Json): StandardSchemaWithJSON<Json, Json> {
  return {
    "~standard": {
      version: 1,
      vendor: "tuesday",
      validate: (value) => ({ value: (value ?? {}) as Json }),
      jsonSchema: { input: () => schema, output: () => schema },
    },
  };
}
