import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import {
  normalizeEditionSlug,
  normalizeInfraImage,
  normalizeSystemSpecDraft,
  splitConstraintList,
  stackValueToString,
  type NormalizeDiscard,
} from "./system-spec-normalize.util.js";

const base = () => ({
  summary: "x",
  scope: { inScope: ["a"], outOfScope: ["b"], actors: [{ name: "admin" }] },
  entities: [
    {
      name: "User",
      tableName: "users",
      fields: [{ name: "id", type: "UUID", constraints: [] }],
    },
  ],
});

describe("normalizeSystemSpecDraft — fixtures del worker real", () => {
  it("(a) projectName ausente: falla sin normalizar y pasa al inyectarlo del proyecto", () => {
    const raw = base();
    assert.equal(systemSpecGraphSchema.safeParse(raw).success, false);
    const out = normalizeSystemSpecDraft(raw, { projectName: "Mi Proyecto" });
    const parsed = systemSpecGraphSchema.safeParse(out);
    assert.equal(parsed.success, true);
    assert.equal(parsed.success && parsed.data.projectName, "Mi Proyecto");
    assert.equal((raw as { projectName?: string }).projectName, undefined, "no muta la entrada");
  });

  it("(b) constraints como strings ('PK', 'NOT NULL', 'FK', 'UNIQUE', 'DEFAULT') pasan a objetos válidos", () => {
    const raw = {
      ...base(),
      projectName: "P",
      entities: [
        { name: "User", tableName: "users", fields: [{ name: "id", type: "UUID", constraints: ["PK"] }] },
        {
          name: "Order",
          tableName: "orders",
          primaryKey: "id",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: ["PRIMARY KEY"] },
            { name: "userId", type: "UUID", constraints: ["NOT NULL", "FK -> User.id", "index"] },
            { name: "status", type: "TEXT", constraints: ["UNIQUE", "DEFAULT 'open'", "AUTO_INCREMENT"] },
          ],
        },
      ],
    };
    assert.equal(systemSpecGraphSchema.safeParse(raw).success, false);
    const parsed = systemSpecGraphSchema.safeParse(normalizeSystemSpecDraft(raw));
    assert.equal(parsed.success, true);
    if (!parsed.success) return;
    const [user, order] = parsed.data.entities;
    // PK → unique + required + primaryKey derivado
    assert.deepEqual(user.fields[0].constraints, [{ type: "unique" }]);
    assert.equal(user.fields[0].required, true);
    assert.equal(user.primaryKey, "id");
    const userId = order.fields[1];
    assert.deepEqual(
      userId.constraints,
      [
        { type: "required" },
        { type: "foreign_key", reference: { entity: "User", field: "id" } },
        { type: "index" },
      ],
    );
    // desconocidos (AUTO_INCREMENT) se descartan; DEFAULT conserva el valor
    assert.deepEqual(order.fields[2].constraints, [{ type: "unique" }, { type: "default", value: "'open'" }]);
  });

  it("(c) stack.database y stack.queue como objetos pasan a string", () => {
    const raw = {
      ...base(),
      projectName: "P",
      stack: {
        database: { name: "PostgreSQL", version: "16" },
        queue: { engine: "BullMQ" },
        cache: { type: "Redis", version: "7" },
        orm: "Prisma",
      },
    };
    assert.equal(systemSpecGraphSchema.safeParse(raw).success, false);
    const parsed = systemSpecGraphSchema.safeParse(normalizeSystemSpecDraft(raw));
    assert.equal(parsed.success, true);
    if (!parsed.success) return;
    assert.equal(parsed.data.stack.database, "PostgreSQL 16");
    assert.equal(parsed.data.stack.queue, "BullMQ");
    assert.equal(parsed.data.stack.cache, "Redis 7");
  });

  it("las tres desviaciones juntas se corrigen en una pasada", () => {
    const raw = {
      ...base(),
      entities: [
        { name: "User", fields: [{ name: "id", type: "UUID", constraints: ["PK", { type: "NOT_NULL" }] }] },
      ],
      stack: { database: { name: "PostgreSQL" }, queue: { name: "BullMQ" } },
    };
    const parsed = systemSpecGraphSchema.safeParse(normalizeSystemSpecDraft(raw, { projectName: "Todo" }));
    assert.equal(parsed.success, true);
  });
});

describe("stackValueToString", () => {
  it("convierte objetos, arrays y números; descarta lo irreconocible", () => {
    assert.equal(stackValueToString({ name: "Redis", version: "7" }), "Redis 7");
    assert.equal(stackValueToString(["a", { name: "b" }]), "a, b");
    assert.equal(stackValueToString(5), "5");
    assert.equal(stackValueToString({ foo: 1 }), undefined);
  });
});

describe("normalizeSystemSpecDraft — constraints en string (R13)", () => {
  type Draft = { entities: Array<{ primaryKey?: string; fields: Array<{ name: string; required?: boolean; constraints: Array<{ type: string; value?: string; reference?: { entity: string; field: string } }> }> }> };
  const norm = (entities: unknown[], onDiscard?: (d: NormalizeDiscard) => void) =>
    normalizeSystemSpecDraft({ entities }, { onDiscard }) as Draft;

  it("splitConstraintList no parte dentro de paréntesis, llaves ni comillas", () => {
    assert.deepEqual(splitConstraintList("PK, NOT NULL; UNIQUE"), ["PK", "NOT NULL", "UNIQUE"]);
    assert.deepEqual(splitConstraintList("DEFAULT '{a,b}', NOT NULL"), ["DEFAULT '{a,b}'", "NOT NULL"]);
    assert.deepEqual(splitConstraintList("FK -> t(a, b), UNIQUE"), ["FK -> t(a, b)", "UNIQUE"]);
    assert.deepEqual(splitConstraintList('DEFAULT "x;y"'), ['DEFAULT "x;y"']);
  });

  it("DEFAULT con coma y FK con paréntesis sobreviven como una sola constraint", () => {
    const out = norm([
      {
        name: "A",
        primaryKey: "id",
        fields: [
          { name: "tags", type: "TEXT", constraints: "DEFAULT '{a,b}', NOT NULL" },
          { name: "tid", type: "UUID", constraints: "FK -> t(a, b)" },
        ],
      },
    ]);
    const [tags, tid] = out.entities[0]!.fields;
    assert.deepEqual(tags!.constraints.map((c) => c.type), ["default", "required"]);
    assert.equal(tags!.constraints[0]!.value, "'{a,b}'");
    assert.deepEqual(tid!.constraints, [{ type: "foreign_key", reference: { entity: "t", field: "a" } }]);
  });

  it("PK compuesta: solo el campo de entity.primaryKey recibe unique; los demás solo required", () => {
    const out = norm([
      {
        name: "Link",
        primaryKey: "a",
        fields: [
          { name: "a", type: "UUID", constraints: ["PK"] },
          { name: "b", type: "UUID", constraints: ["PK"] },
        ],
      },
    ]);
    const [a, b] = out.entities[0]!.fields;
    assert.deepEqual(a!.constraints, [{ type: "unique" }]);
    assert.deepEqual(b!.constraints, []);
    assert.equal(a!.required, true);
    assert.equal(b!.required, true);
    assert.equal(out.entities[0]!.primaryKey, "a");
  });

  it("registra lo descartado vía onDiscard", () => {
    const seen: NormalizeDiscard[] = [];
    norm([{ name: "A", primaryKey: "id", fields: [{ name: "x", type: "TEXT", constraints: ["WEIRD thing"] }] }], (d) =>
      seen.push(d),
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0]!.entity, "A");
    assert.equal(seen[0]!.field, "x");
    assert.match(seen[0]!.raw, /WEIRD/);
  });
});

describe("normalizeInfraImage / infra.services[].image", () => {
  it("repara las formas habituales del LLM y deja intactas las válidas", () => {
    assert.equal(normalizeInfraImage("postgres 16"), "postgres:16");
    assert.equal(normalizeInfraImage("postgres:16 (alpine)"), "postgres:16");
    assert.equal(normalizeInfraImage("`redis:7`"), "redis:7");
    assert.equal(normalizeInfraImage("ghcr.io/acme/api:1.2.3"), "ghcr.io/acme/api:1.2.3");
    assert.equal(normalizeInfraImage("   "), undefined);
  });

  it("normalizeSystemSpecDraft corrige la imagen en el grafo y lo registra", () => {
    const seen: NormalizeDiscard[] = [];
    const out = normalizeSystemSpecDraft(
      { infra: { services: [{ name: "db", image: "postgres 16" }, { name: "cache", image: "redis:7" }] } },
      { onDiscard: (d) => seen.push(d) },
    ) as { infra: { services: { image: string }[] } };
    assert.deepEqual(out.infra.services.map((x) => x.image), ["postgres:16", "redis:7"]);
    assert.equal(seen.length, 1);
    assert.match(seen[0]!.reason, /postgres:16/);
  });
});

describe("CL-23: normalización de ediciones (tier/plan → edition kebab-case)", () => {
  it("normaliza slugs y alias cuando distribution.enabled=true", () => {
    assert.equal(normalizeEditionSlug("OSS Core"), "oss-core");
    assert.equal(normalizeEditionSlug("Enterprise_Plus"), "enterprise-plus");
    assert.equal(normalizeEditionSlug("123-bad"), undefined);

    const out = normalizeSystemSpecDraft({
      distribution: {
        enabled: true,
        defaultEdition: "OSS Core",
        editions: [
          { id: "OSS Core", name: "Core", license: "Apache-2.0", extends: [] },
          { id: "Commercial_Plus", name: "Comercial", license: "Proprietary", extends: ["OSS Core"] },
        ],
      },
      entities: [
        {
          name: "User",
          tier: "OSS Core",
          fields: [
            { name: "id", type: "UUID" },
            { name: "stripe_id", type: "String", plan: "Commercial_Plus" },
          ],
        },
      ],
      infra: { envVars: [{ name: "STRIPE_KEY", licenseTier: "Commercial_Plus" }] },
    }) as {
      distribution: { defaultEdition: string; editions: { id: string; extends: string[] }[] };
      entities: { edition?: string; tier?: string; fields: { edition?: string; plan?: string }[] }[];
      infra: { envVars: { edition?: string }[] };
    };

    assert.equal(out.distribution.defaultEdition, "oss-core");
    assert.deepEqual(
      out.distribution.editions.map((e) => e.id),
      ["oss-core", "commercial-plus"],
    );
    assert.deepEqual(out.distribution.editions[1]!.extends, ["oss-core"]);
    assert.equal(out.entities[0]!.edition, "oss-core");
    assert.equal(out.entities[0]!.tier, undefined);
    assert.equal(out.entities[0]!.fields[1]!.edition, "commercial-plus");
    assert.equal(out.infra.envVars[0]!.edition, "commercial-plus");
  });

  it("descarta etiquetas de edición huérfanas cuando no hay distribution habilitada", () => {
    const seen: NormalizeDiscard[] = [];
    const out = normalizeSystemSpecDraft(
      {
        entities: [{ name: "Order", tier: "commercial", fields: [{ name: "id", type: "UUID" }] }],
      },
      { onDiscard: (d) => seen.push(d) },
    ) as { entities: { edition?: string; tier?: string }[] };
    assert.equal(out.entities[0]!.edition, undefined);
    assert.equal(out.entities[0]!.tier, undefined);
    assert.ok(seen.some((s) => s.field === "tier" && /distribution no está habilitada/i.test(s.reason)));
  });
});
