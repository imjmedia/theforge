import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import { zodToCompactJsonSchema } from "./zod-json-schema.util.js";

describe("zodToCompactJsonSchema", () => {
  it("marca required solo los campos sin default/optional y refleja enums y arrays", () => {
    const schema = z.object({
      name: z.string().min(1),
      note: z.string().optional(),
      role: z.enum(["a", "b"]).default("a"),
      tags: z.array(z.string()).min(1),
      env: z.record(z.number()),
    });
    const out = zodToCompactJsonSchema(schema);
    assert.deepEqual(out.required, ["name", "tags", "env"]);
    assert.deepEqual(out.properties?.role, { type: "string", enum: ["a", "b"] });
    assert.equal(out.properties?.name.minLength, 1);
    assert.equal(out.properties?.tags.minItems, 1);
    assert.deepEqual(out.properties?.env, { type: "object", additionalProperties: { type: "number" } });
  });

  it("corta esquemas recursivos (z.lazy) por profundidad", () => {
    type Node = { child?: Node };
    const node: z.ZodType<Node> = z.lazy(() => z.object({ child: node.optional() }));
    const out = zodToCompactJsonSchema(node, 4);
    assert.ok(JSON.stringify(out).length < 1_000);
  });

  it("un constructo desconocido degrada a cualquier valor", () => {
    assert.deepEqual(zodToCompactJsonSchema(z.any()), {});
  });
});
