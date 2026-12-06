import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractMddSection } from "../../spec-kit-bundle.js";
import {
  compileDataContract,
  compileSystemSpecBundle,
  compileSystemSpecToAgentsMd,
  compileSystemSpecToDockerCompose,
  compileSystemSpecToEnvExample,
  compileSystemSpecToMdd7Sections,
  compileSystemSpecToMermaidEr,
  compileSystemSpecToOpenApi,
  compileSystemSpecToPrismaSchema,
  compileSystemSpecToSpecMd,
  compileSystemSpecToSqlDdl,
  registerOrmAdapter,
  resolveOrmAdapter,
  systemSpecGraphSchema,
  type SystemSpecGraph,
} from "../index.js";

function buildFullSpec(overrides?: Partial<SystemSpecGraph>): SystemSpecGraph {
  const base = systemSpecGraphSchema.parse({
    projectName: "LedgerCore",
    summary: "Plataforma de conciliación de facturas B2B.",
    scope: {
      inScope: ["Gestión de clientes", "Emisión de facturas", "Transferencias entre cuentas"],
      outOfScope: ["Facturación CFDI 4.0", "App móvil nativa"],
      actors: [
        { name: "admin", description: "Administrador financiero" },
        { name: "analyst", description: "Analista contable" },
      ],
    },
    stack: {
      runtime: "Node.js 22",
      backendFramework: "NestJS 11",
      frontendFramework: "React 19",
      database: "PostgreSQL 16",
      orm: "Prisma",
      packageManager: "pnpm",
      packages: [
        { name: "@nestjs/common", version: "11.0.0", purpose: "API HTTP" },
        { name: "zod", version: "3.23.8", purpose: "Validación de esquemas" },
      ],
    },
    technicalMetadata: ["high_security", "cicd_pipeline"],
    entities: [
      {
        name: "Customer",
        tableName: "customers",
        primaryKey: "id",
        indexes: ["taxId"],
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          { name: "taxId", type: "String", required: true, constraints: [{ type: "unique" }] },
          {
            name: "status",
            type: "String",
            required: true,
            constraints: [{ type: "default", value: "active" }, { type: "index" }],
          },
        ],
      },
      {
        name: "Invoice",
        tableName: "invoices",
        primaryKey: "id",
        indexes: ["customerId, issuedAt"],
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          {
            name: "customerId",
            type: "UUID",
            required: true,
            constraints: [
              {
                type: "foreign_key",
                reference: { entity: "Customer", field: "id", onDelete: "CASCADE" },
              },
            ],
          },
          {
            name: "reviewedById",
            type: "UUID",
            required: false,
            constraints: [
              {
                type: "foreign_key",
                reference: { entity: "Customer", field: "id", onDelete: "SET_NULL" },
              },
            ],
          },
          { name: "amountCents", type: "Int", required: true, constraints: [{ type: "default", value: "0" }] },
          { name: "issuedAt", type: "DateTime", required: true, constraints: [{ type: "default", value: "now()" }] },
        ],
      },
      {
        name: "Category",
        tableName: "categories",
        primaryKey: "id",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          { name: "name", type: "String", required: true, constraints: [{ type: "unique" }] },
          {
            name: "parentId",
            type: "UUID",
            required: true,
            constraints: [
              {
                type: "foreign_key",
                reference: { entity: "Category", field: "id", onDelete: "SET_NULL" },
              },
            ],
          },
        ],
      },
    ],
    endpoints: [
      {
        path: "/api/invoices",
        method: "POST",
        description: "Crear factura",
        authRequired: true,
        rolesAllowed: ["admin"],
        targetEntity: "Invoice",
        requestSchema: {
          type: "object",
          required: ["customerId", "amountCents"],
          properties: {
            customerId: { type: "string", format: "uuid" },
            amountCents: { type: "integer" },
          },
        },
        responseSchema: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string", format: "uuid" } },
        },
      },
      {
        path: "/api/invoices/:id",
        method: "GET",
        description: "Obtener factura por ID",
        authRequired: true,
        rolesAllowed: ["admin", "analyst"],
        targetEntity: "Invoice",
      },
    ],
    services: [
      {
        name: "InvoicesModule",
        layer: "backend_module",
        handledEndpoints: ["/api/invoices", "/api/invoices/:id"],
        dependencies: ["PrismaService"],
      },
    ],
    screens: [
      {
        id: "SCR-INV-LIST",
        name: "Facturas",
        route: "/invoices",
        authRequired: true,
        entities: ["Invoice", "Customer"],
      },
    ],
    invariants: [
      {
        id: "INV-01",
        title: "Monto positivo",
        rule: "amountCents debe ser mayor que 0",
        entities: ["Invoice"],
        gherkin: "Given amountCents <= 0\nWhen POST /api/invoices\nThen status 400",
      },
    ],
    security: {
      authStrategy: "JWT Bearer + RBAC",
      rbacMatrix: [
        { role: "admin", resource: "invoices", actions: ["create", "read", "update", "delete"] },
        { role: "analyst", resource: "invoices", actions: ["read"] },
      ],
      rateLimiting: "100 req/min por IP",
      sensitiveDataNotes: ["Enmascarar taxId en logs"],
    },
    infra: {
      envVars: [
        {
          name: "DATABASE_URL",
          required: true,
          example: "postgresql://user:pass@localhost:5432/ledger",
          description: "Cadena de conexión PostgreSQL",
        },
        {
          name: "JWT_SECRET",
          required: true,
          example: "change_me_secret",
        },
      ],
      services: [
        {
          name: "postgres",
          image: "postgres:16-alpine",
          ports: ["5432:5432"],
          env: { POSTGRES_DB: "ledger" },
        },
      ],
      deploymentTarget: "Docker / Fly.io",
      healthCheckPath: "/health",
    },
    adrs: [
      {
        id: "ADR-001",
        title: "Montos en centavos",
        decision: "Usar Int para amountCents",
        rationale: "Evitar errores de punto flotante",
      },
    ],
  });

  return systemSpecGraphSchema.parse({ ...base, ...overrides });
}

describe("SystemSpecGraph Phase 2 deterministic compilers", () => {
  it("compila schema.prisma válido con múltiples FKs, auto-relaciones, SET_NULL, @@map y @@index", () => {
    const spec = buildFullSpec();
    const prisma = compileSystemSpecToPrismaSchema(spec);

    assert.match(prisma, /generator client \{\s+provider = "prisma-client-js"/);
    assert.match(prisma, /datasource db \{\s+provider = "postgresql"/);
    assert.match(prisma, /model Customer \{/);
    assert.match(prisma, /id String @id @default\(uuid\(\)\)/);
    assert.match(prisma, /taxId String @unique/);
    assert.match(prisma, /status String @default\("active"\)/);
    assert.match(prisma, /@@index\(\[status\]\)/);
    assert.match(prisma, /@@index\(\[taxId\]\)/);
    assert.match(prisma, /@@map\("customers"\)/);

    // Múltiples FKs hacia Customer desde Invoice con nombres de relación únicos
    assert.match(
      prisma,
      /customer Customer @relation\("CustomerToInvoice_customerId", fields: \[customerId\], references: \[id\], onDelete: Cascade\)/,
    );
    assert.match(prisma, /reviewedById String\?/);
    assert.match(
      prisma,
      /reviewedBy Customer\? @relation\("CustomerToInvoice_reviewedById", fields: \[reviewedById\], references: \[id\], onDelete: SetNull\)/,
    );
    assert.match(prisma, /invoices_customerId Invoice\[\] @relation\("CustomerToInvoice_customerId"\)/);
    assert.match(prisma, /invoices_reviewedById Invoice\[\] @relation\("CustomerToInvoice_reviewedById"\)/);

    // Auto-relación con SET_NULL fuerza scalar y relación opcionales (?) aunque required sea true
    assert.match(prisma, /parentId String\?/);
    assert.match(
      prisma,
      /parent Category\? @relation\("CategoryToCategory_parentId", fields: \[parentId\], references: \[id\], onDelete: SetNull\)/,
    );
    assert.match(prisma, /categories Category\[\] @relation\("CategoryToCategory_parentId"\)/);
    assert.match(prisma, /@@index\(\[customerId, issuedAt\]\)/);
  });

  it("resuelve provider sqlite/mysql en Prisma y evita colisiones de nombre en relaciones", () => {
    const sqliteSpec = buildFullSpec({
      stack: {
        ...buildFullSpec().stack,
        database: "SQLite 3",
      },
      entities: [
        {
          name: "User",
          primaryKey: "id",
          fields: [{ name: "id", type: "UUID", required: true, constraints: [] }],
        },
        {
          name: "Profile",
          primaryKey: "id",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            { name: "user", type: "String", required: true, constraints: [] },
            {
              name: "userId",
              type: "UUID",
              required: true,
              constraints: [
                { type: "unique" },
                { type: "foreign_key", reference: { entity: "User", field: "id", onDelete: "RESTRICT" } },
              ],
            },
          ],
        },
      ],
    });
    const prisma = compileSystemSpecToPrismaSchema(sqliteSpec);
    assert.match(prisma, /provider = "sqlite"/);
    // Colisión con el campo escalar "user" -> "user_rel"
    assert.match(
      prisma,
      /user_rel User @relation\("UserToProfile_userId", fields: \[userId\], references: \[id\], onDelete: Restrict\)/,
    );
    // 1:1 porque userId tiene @unique -> inverso opcional Profile?
    assert.match(prisma, /profile Profile\? @relation\("UserToProfile_userId"\)/);

    const mysqlSpec = buildFullSpec({
      stack: { ...buildFullSpec().stack, database: "MySQL 8" },
    });
    assert.match(compileSystemSpecToPrismaSchema(mysqlSpec), /provider = "mysql"/);
  });

  it("compila SQL DDL determinista con CREATE TABLE IF NOT EXISTS, UNIQUE, DEFAULT y CREATE INDEX IF NOT EXISTS", () => {
    const spec = buildFullSpec();
    const sql = compileSystemSpecToSqlDdl(spec);

    assert.match(sql, /CREATE TABLE IF NOT EXISTS customers \(/);
    assert.match(sql, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
    assert.match(sql, /tax_id VARCHAR\(255\) NOT NULL UNIQUE/);
    assert.match(sql, /status VARCHAR\(255\) NOT NULL DEFAULT 'active'/);
    assert.match(sql, /amount_cents INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /REFERENCES customers\(id\) ON DELETE CASCADE/);
    assert.match(sql, /reviewed_by_id UUID REFERENCES customers\(id\) ON DELETE SET NULL/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_customers_status ON customers \(status\);/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_invoices_customer_id_issued_at ON invoices \(customer_id, issued_at\);/);

    // Orden topológico: customers antes de invoices
    assert.ok(sql.indexOf("CREATE TABLE IF NOT EXISTS customers") < sql.indexOf("CREATE TABLE IF NOT EXISTS invoices"));
  });

  it("resuelve adaptadores ORM (Prisma vs Drizzle/TypeORM/SQLAlchemy) y compila contrato de datos", () => {
    assert.equal(resolveOrmAdapter("Prisma").path, "contracts/schema.prisma");
    assert.equal(resolveOrmAdapter("Drizzle").path, "contracts/schema.sql");
    assert.equal(resolveOrmAdapter("TypeORM").orm, "sql");
    assert.equal(resolveOrmAdapter("SQLAlchemy").orm, "sql");
    assert.equal(resolveOrmAdapter("Kysely").orm, "sql");
    assert.equal(resolveOrmAdapter(undefined).orm, "sql");

    const prismaContract = compileDataContract(buildFullSpec());
    assert.equal(prismaContract.orm, "prisma");
    assert.equal(prismaContract.path, "contracts/schema.prisma");
    assert.match(prismaContract.content, /model Customer/);

    const drizzleSpec = buildFullSpec({
      stack: { ...buildFullSpec().stack, orm: "Drizzle" },
    });
    const drizzleContract = compileDataContract(drizzleSpec);
    assert.equal(drizzleContract.orm, "sql");
    assert.equal(drizzleContract.path, "contracts/schema.sql");
    assert.match(drizzleContract.content, /CREATE TABLE IF NOT EXISTS customers/);

    registerOrmAdapter("custom-orm", {
      orm: "sql",
      path: "contracts/custom.sql",
      compile: () => "-- custom\n",
    });
    assert.equal(resolveOrmAdapter("custom-orm").path, "contracts/custom.sql");
  });

  it("compila OpenAPI 3.1.0 válido en objeto, YAML y JSON", () => {
    const spec = buildFullSpec();
    const openapi = compileSystemSpecToOpenApi(spec);
    assert.equal(openapi.specObject.openapi, "3.1.0");
    assert.match(openapi.yaml, /^openapi:\s*"?3\.1\.0"?/m);
    assert.match(openapi.yaml, /\/api\/invoices:/);
    const parsedJson = JSON.parse(openapi.json) as Record<string, unknown>;
    assert.equal(parsedJson.openapi, "3.1.0");
  });

  it("compila Mermaid erDiagram limpio sin 'PK, FK' y solo relaciones entre entidades existentes", () => {
    const base = buildFullSpec();
    // Añadir FK colgante hacia entidad inexistente para verificar filtrado defensivo
    const specWithDanglingFk: SystemSpecGraph = {
      ...base,
      entities: [
        ...base.entities,
        {
          name: "AuditLog",
          primaryKey: "id",
          indexes: [],
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            {
              name: "ghostId",
              type: "UUID",
              required: true,
              constraints: [
                { type: "foreign_key", reference: { entity: "GhostEntity", field: "id" } },
              ],
            },
          ],
        },
      ],
    };

    const er = compileSystemSpecToMermaidEr(specWithDanglingFk);
    assert.ok(er.startsWith("erDiagram\n"));
    assert.doesNotMatch(er, /PK,\s*FK/);
    assert.doesNotMatch(er, /PK\s+FK/);
    assert.match(er, /uuid id PK/);
    assert.match(er, /string tax_id UK/);
    assert.match(er, /uuid customer_id FK/);
    assert.match(er, /customers \|\|--o\{ invoices : "customer_id"/);
    assert.doesNotMatch(er, /ghost_entit/i);
  });

  it("el ER usa los mismos nombres de tabla que el DDL (tableName explícito)", () => {
    const base = buildFullSpec();
    const spec: SystemSpecGraph = {
      ...base,
      entities: [
        {
          name: "SesionOIDCLocal",
          tableName: "sesiones_oidc_local",
          primaryKey: "id",
          indexes: [],
          fields: [{ name: "id", type: "UUID", required: true, constraints: [] }],
        },
      ],
    };
    const er = compileSystemSpecToMermaidEr(spec);
    assert.match(er, /^  sesiones_oidc_local \{$/m);
    assert.match(compileDataContract({ ...spec, stack: { ...spec.stack, orm: "Drizzle" } }).content, /CREATE TABLE IF NOT EXISTS sesiones_oidc_local/);
  });

  it("compila SPEC.md v2 conciso y MDD canónico de 7 secciones", () => {
    const spec = buildFullSpec();
    const specMd = compileSystemSpecToSpecMd(spec);
    assert.match(specMd, /### In-Scope/);
    assert.match(specMd, /### Out-of-Scope/);
    assert.match(specMd, /```gherkin/);
    assert.match(specMd, /ADR-001/);
    assert.match(specMd, /contracts\/schema\.prisma/);
    assert.match(specMd, /contracts\/openapi\.yaml/);
    // SPEC.md no debe duplicar DDL ni bloques model Prisma
    assert.doesNotMatch(specMd, /CREATE TABLE/);
    assert.doesNotMatch(specMd, /model Customer \{/);

    const mdd = compileSystemSpecToMdd7Sections(spec);
    for (let i = 1; i <= 7; i++) {
      assert.ok(extractMddSection(mdd, i).length > 0, `Falta sección ## ${i} en MDD`);
    }
    const sec1 = extractMddSection(mdd, 1);
    assert.match(sec1, /### Mapa de contextos delimitados \(DDD\)/);
    assert.match(sec1, /### Glosario de dominio/);
    const sec3 = extractMddSection(mdd, 3);
    assert.match(sec3, /```prisma/);
    assert.match(sec3, /```mermaid\nerDiagram/);
    const sec4 = extractMddSection(mdd, 4);
    assert.match(sec4, /\| Método \| Ruta \| Descripción \| Auth \| Entidad \|/);
    assert.match(sec4, /\| POST \| `\/api\/invoices` \| Crear factura \| JWT \(admin\) \| Invoice \|/);
    assert.match(sec4, /### Contratos de Payload \(Request \/ Response\)/);
    assert.match(sec4, /#### POST \/api\/invoices/);
    assert.match(sec4, /\*\*Request body:\*\*/);
    assert.match(sec4, /\*\*Response body:\*\*/);
    assert.match(sec4, /```json\n\{/);
    // El gate del MDD (validateMddStructure) exige este heading canónico de §5.
    assert.match(mdd, /^## 5\. Lógica y Edge Cases$/m);
    const sec5 = extractMddSection(mdd, 5);
    assert.match(sec5, /INV-01/);
    assert.match(sec5, /SCR-INV-LIST/);
    const sec6 = extractMddSection(mdd, 6);
    assert.match(sec6, /JWT Bearer \+ RBAC/);
    const sec7 = extractMddSection(mdd, 7);
    assert.match(sec7, /postgres:16-alpine/);
  });

  it("compila .env.example y docker-compose.yml o retorna null si están vacíos", () => {
    const full = buildFullSpec();
    const env = compileSystemSpecToEnvExample(full);
    const compose = compileSystemSpecToDockerCompose(full);
    assert.ok(env !== null);
    assert.match(env, /DATABASE_URL=/);
    assert.ok(compose !== null);
    assert.match(compose, /services:\n {2}postgres:\n {4}image: postgres:16-alpine/);

    const emptyInfra = buildFullSpec({
      infra: { envVars: [], services: [], healthCheckPath: "/health" },
    });
    assert.equal(compileSystemSpecToEnvExample(emptyInfra), null);
    assert.equal(compileSystemSpecToDockerCompose(emptyInfra), null);
  });

  it("adversarial: saltos de línea y sintaxis YAML en infra no crean líneas ni claves nuevas", () => {
    const base = buildFullSpec();
    const evil = {
      ...base,
      infra: {
        ...base.infra,
        envVars: [
          {
            name: "OK_VAR\nEVIL=1",
            required: true,
            example: "valor\nPRIVILEGED=true",
            description: "desc\n- privileged: true\r\nEVIL2=1\u2028EVIL3=1",
          },
        ],
        services: [
          {
            name: "web\n  privileged: true",
            image: "nginx:1.27\n    privileged: true",
            ports: ["80:80\n      - 22:22"],
            env: {
              "A: b\n    privileged": "x\n    volumes:\n      - /:/host",
              GOOD: "ok: -  privileged\r\nvolumes: [/]",
            },
          },
          { name: "\n\n", image: "x", ports: [], env: {} },
          { name: "svc2", image: "   \n ", ports: [], env: {} },
        ],
      },
    } as SystemSpecGraph;

    const compose = compileSystemSpecToDockerCompose(evil);
    assert.ok(compose !== null);
    const lines = compose.trimEnd().split("\n");
    // Una sola clave de servicio, sin claves ajenas al esquema que emite el compilador.
    const keys = lines.map((l) => l.trim().replace(/^- /, "").split(":")[0]!);
    assert.equal(lines.filter((l) => /^ {2}[^ ]/.test(l)).length, 1);
    for (const forbidden of ["privileged", "volumes", "- /:/host"]) {
      assert.ok(!lines.some((l) => l.trim().startsWith(forbidden)), `línea ${forbidden}`);
    }
    assert.ok(keys.every((k) => k.length > 0));
    assert.match(compose, /^ {2}web-privileged-true:$/m);
    assert.match(compose, /^ {4}image: nginx:1\.27privileged:true$/m);
    assert.ok(!compose.includes("\r"));
    assert.ok(!compose.includes("\u2028"));
    // Cada clave de env es un identificador y su valor queda en una sola línea cotizada.
    for (const l of lines.filter((l) => /^ {6}[^ -]/.test(l))) {
      assert.match(l, /^ {6}[A-Za-z_][A-Za-z0-9_]*: ("([^"\\]|\\.)*"|[A-Za-z0-9_./]+)$/);
    }

    const env = compileSystemSpecToEnvExample(evil);
    assert.ok(env !== null);
    const envLines = env.trimEnd().split("\n");
    for (const l of envLines) {
      assert.ok(l === "" || l.startsWith("#") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(l), `línea inesperada: ${l}`);
    }
    assert.equal(envLines.filter((l) => /^[A-Za-z_]/.test(l)).length, 1);
    assert.ok(!envLines.some((l) => l.startsWith("EVIL") || l.startsWith("PRIVILEGED")));
  });

  it("adversarial: el esquema rechaza nombres de servicio, imágenes y claves de env peligrosos", () => {
    const parseInfra = (infra: unknown) =>
      systemSpecGraphSchema.safeParse({ ...buildFullSpec(), infra }).success;
    assert.equal(parseInfra({ services: [{ name: "web\nprivileged", image: "nginx" }] }), false);
    assert.equal(parseInfra({ services: [{ name: "web", image: "nginx\n privileged: true" }] }), false);
    assert.equal(parseInfra({ services: [{ name: "web", image: "nginx latest" }] }), false);
    assert.equal(parseInfra({ services: [{ name: "web", image: "nginx", env: { "A: b": "x" } }] }), false);
    assert.equal(parseInfra({ envVars: [{ name: "BAD NAME" }] }), false);
    assert.equal(parseInfra({ services: [{ name: "web-1.api", image: "ghcr.io/org/app:1.2@sha256:abc", env: { A_1: "x" } }] }), true);
  });

  it("compila AGENTS.md ≤ 60 líneas y bundle completo con extraFiles", () => {
    const spec = buildFullSpec();
    const agents = compileSystemSpecToAgentsMd(spec, ["SPEC.md", "contracts/schema.prisma"]);
    assert.ok(agents.trimEnd().split("\n").length <= 60);
    assert.match(agents, /contracts\/schema\.prisma/);

    const bundle = compileSystemSpecBundle(spec, {
      extraFiles: [{ path: "TASKS.md", content: "- [ ] Implementar módulo facturas\n" }],
    });
    const paths = bundle.files.map((f) => f.path);
    assert.equal(paths[0], "AGENTS.md");
    assert.ok(paths.includes("SPEC.md"));
    assert.ok(paths.includes("contracts/schema.prisma"));
    assert.ok(paths.includes("contracts/openapi.yaml"));
    assert.ok(paths.includes("design/pantallas.md"));
    assert.ok(paths.includes(".env.example"));
    assert.ok(paths.includes("docker-compose.yml"));
    assert.ok(paths.includes("TASKS.md"));
    assert.equal(bundle.dataContract.orm, "prisma");
    assert.equal(bundle.openApiSpec.openapi, "3.1.0");
    assert.ok(bundle.agentsMd.trimEnd().split("\n").length <= 60);
  });

  it("mapea tipos SQL parametrizados (DECIMAL(12,6), NUMERIC(10,2), TIMESTAMPTZ, SMALLINT) a tipos Prisma correctos", () => {
    const spec = buildFullSpec({
      entities: [
        {
          name: "AiInvocation",
          tableName: "ai_invocations",
          primaryKey: "id",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            { name: "estimated_cost_usd", type: "DECIMAL(12,6)", required: true, constraints: [{ type: "default", value: "0" }] },
            { name: "tax_rate", type: "NUMERIC(5,2)", required: false, constraints: [] },
            { name: "retry_count", type: "SMALLINT", required: true, constraints: [{ type: "default", value: "0" }] },
            { name: "created_at", type: "TIMESTAMP WITH TIME ZONE", required: true, constraints: [{ type: "default", value: "now()" }] },
          ],
        },
      ],
    });
    const prisma = compileSystemSpecToPrismaSchema(spec);
    assert.match(prisma, /estimated_cost_usd Decimal @default\(0\) @db\.Decimal\(12, 6\)/);
    assert.match(prisma, /tax_rate Decimal\? @db\.Decimal\(5, 2\)/);
    assert.match(prisma, /retry_count Int @default\(0\)/);
    assert.match(prisma, /created_at DateTime @default\(now\(\)\)/);
  });
});

describe("SPEC/MDD: eventos, módulos, glosario y pendientes", () => {
  const spec = systemSpecGraphSchema.parse({
    projectName: "Ghost",
    summary: "Resumen. Cumple UAT-06.",
    scope: { actors: [{ name: "Usuario" }] },
    entities: [{ name: "Documento", description: "Archivo subido", fields: [{ name: "id", type: "uuid" }] }],
    services: [
      { name: "modulo-documentos", layer: "backend_module", dependencies: ["modulo-auditoria"] },
      { name: "modulo-auditoria", layer: "backend_module" },
    ],
    adrs: [
      { id: "adr-uno", title: "Uno", decision: "Decisión. El canal queda pendiente de confirmación con operaciones.", rationale: "Por R-03." },
      { id: "adr-supuestos-pendientes", title: "Supuestos", decision: "(a) Claim de grupo: se usa X. (b) prompt=none: se intenta una vez.", rationale: "x" },
      { id: "evento-doc-subido", title: "Evento subido", decision: "Productor: modulo-documentos. Consumidores: modulo-auditoria. Carga: idEvento.", rationale: "Desacopla." },
    ],
  });

  it("SPEC separa ADRs de eventos y agrega módulos, glosario y pendientes", () => {
    const md = compileSystemSpecToSpecMd(spec);
    const adrs = md.slice(md.indexOf("## Decisiones de Arquitectura"), md.indexOf("## Eventos de Dominio"));
    assert.doesNotMatch(adrs, /evento-doc-subido/);
    assert.match(md, /## Eventos de Dominio[\s\S]*### evento-doc-subido: Evento subido[\s\S]*- \*\*Productor:\*\* modulo-documentos\./);
    assert.match(md, /- \*\*Consumidores:\*\* modulo-auditoria\./);
    assert.match(md, /## Módulos y Contextos[\s\S]*`modulo-documentos` \| `backend_module` \| modulo-auditoria/);
    assert.match(md, /## Glosario de Dominio[\s\S]*- \*\*Documento:\*\* Archivo subido/);
    assert.match(md, /## Supuestos y Decisiones Abiertas[\s\S]*adr-supuestos-pendientes:\*\* \(a\) Claim de grupo/);
    assert.match(md, /adr-supuestos-pendientes:\*\* \(b\) prompt=none/);
    assert.match(md, /adr-uno:\*\* El canal queda pendiente/);
    assert.match(md, /no definidas en este grafo:\*\* R-03, UAT-06\./);
  });

  it("SPEC incluye una estructura de carpetas sugerida derivada de las capas de los módulos", () => {
    const withLayers = systemSpecGraphSchema.parse({
      projectName: "Ghost",
      stack: { runtime: "Python 3.12" },
      services: [
        { name: "modulo-documentos", layer: "backend_module" },
        { name: "modulo-auditoria", layer: "backend_module" },
        { name: "modulo-retencion", layer: "worker_queue" },
        { name: "frontend-web", layer: "frontend_surface" },
      ],
    });
    const md = compileSystemSpecToSpecMd(withLayers);
    const section = md.slice(md.indexOf("### Estructura de carpetas sugerida"));
    assert.match(section, /Es una convención sugerida/);
    assert.match(
      section,
      /```text\napp\/\n├── modules\/\n│   ├── modulo-documentos\/\n│   └── modulo-auditoria\/\n└── workers\/\n    └── modulo-retencion\/\nfrontend-web\/\n```/,
    );
    // Runtime no Python → `src/`; sin servicios no hay sección.
    const node = compileSystemSpecToSpecMd(
      systemSpecGraphSchema.parse({ projectName: "N", stack: { runtime: "Node 22" }, services: [{ name: "api", layer: "backend_module" }] }),
    );
    assert.match(node, /```text\nsrc\/\n└── modules\/\n    └── api\/\n```/);
    assert.doesNotMatch(compileSystemSpecToSpecMd(systemSpecGraphSchema.parse({ projectName: "Vacío" })), /Estructura de carpetas/);
  });

  it("MDD separa los eventos de los ADRs", () => {
    const mdd = compileSystemSpecToMdd7Sections(spec);
    assert.match(mdd, /### Decisiones de Arquitectura \(ADRs\)[\s\S]*adr-uno[\s\S]*### Eventos de Dominio[\s\S]*evento-doc-subido/);
    const adrBlock = mdd.slice(mdd.indexOf("### Decisiones de Arquitectura"), mdd.indexOf("### Eventos de Dominio"));
    assert.doesNotMatch(adrBlock, /evento-doc-subido/);
  });
});

describe("DDL: tipos parametrizados", () => {
  it("respeta VARCHAR(n), CHAR(n), NUMERIC/DECIMAL(p,s) y timestamps con zona", () => {
    const spec = systemSpecGraphSchema.parse({
      projectName: "G",
      entities: [
        {
          name: "Reg",
          fields: [
            { name: "id", type: "uuid" },
            { name: "ip_address", type: "VARCHAR(45)" },
            { name: "user_agent", type: "VARCHAR(512)" },
            { name: "umbral", type: "DECIMAL(3,2)" },
            { name: "pais", type: "CHAR(2)" },
            { name: "ts", type: "TIMESTAMP WITH TIME ZONE" },
            { name: "otro", type: "string" },
          ],
        },
      ],
    });
    const ddl = compileSystemSpecToSqlDdl(spec);
    assert.match(ddl, /ip_address VARCHAR\(45\)/);
    assert.match(ddl, /user_agent VARCHAR\(512\)/);
    assert.match(ddl, /umbral NUMERIC\(3, 2\)/);
    assert.match(ddl, /pais CHAR\(2\)/);
    assert.match(ddl, /ts TIMESTAMPTZ/);
    assert.match(ddl, /otro VARCHAR\(255\)/);
  });
});

describe("Compilación condicional por ediciones (SPLE)", () => {
  function openCoreSpec() {
    return systemSpecGraphSchema.parse({
      projectName: "ForgeCloud",
      summary: "Plataforma Open Core.",
      distribution: {
        enabled: true,
        defaultEdition: "oss-core",
        editions: [
          { id: "oss-core", name: "Open Source Core", license: "Apache-2.0", extends: [], repoHint: "org/core" },
          { id: "commercial", name: "Commercial", license: "Proprietary", extends: ["oss-core"], repoHint: "org/com" },
        ],
        extensionPoints: [
          {
            id: "ext-billing",
            name: "BillingHookPort",
            hostService: "core-api",
            kind: "port_interface",
            contract: "Hook post-evento para planes",
            allowedEditions: ["commercial"],
          },
        ],
      },
      stack: {
        runtime: "Node.js 22",
        backendFramework: "NestJS 11",
        frontendFramework: "React 19",
        database: "PostgreSQL 16",
        orm: "Prisma 5",
        packageManager: "pnpm",
        packages: [
          { name: "zod", version: "3.23.8", edition: "oss-core" },
          { name: "stripe", version: "16.0.0", edition: "commercial" },
        ],
      },
      services: [
        { name: "core-api", layer: "backend_module", handledEndpoints: ["/api/v1/users"], dependencies: [], edition: "oss-core" },
        { name: "billing-module", layer: "backend_module", handledEndpoints: ["/api/v1/billing/checkout"], dependencies: ["core-api"], edition: "commercial" },
      ],
      entities: [
        {
          name: "User",
          tableName: "users",
          primaryKey: "id",
          edition: "oss-core",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
            { name: "email", type: "VARCHAR(255)", required: true, constraints: [{ type: "unique" }] },
            { name: "stripe_customer_id", type: "VARCHAR(120)", required: false, edition: "commercial", constraints: [] },
          ],
        },
        {
          name: "BillingSubscription",
          tableName: "billing_subscriptions",
          primaryKey: "id",
          edition: "commercial",
          fields: [
            { name: "id", type: "UUID", required: true, edition: "commercial", constraints: [{ type: "unique" }] },
            {
              name: "user_id",
              type: "UUID",
              required: true,
              edition: "commercial",
              constraints: [{ type: "foreign_key", reference: { entity: "User", field: "id" } }],
            },
          ],
        },
      ],
      endpoints: [
        { path: "/api/v1/users", method: "GET", authRequired: true, rolesAllowed: ["member"], targetEntity: "User", edition: "oss-core" },
        { path: "/api/v1/billing/checkout", method: "POST", authRequired: true, rolesAllowed: ["billing_admin"], targetEntity: "BillingSubscription", edition: "commercial" },
      ],
      screens: [
        { id: "scr-users", name: "Usuarios", route: "/users", authRequired: true, entities: ["User"], edition: "oss-core" },
        { id: "scr-billing", name: "Facturación", route: "/billing", authRequired: true, entities: ["BillingSubscription"], edition: "commercial" },
      ],
      invariants: [
        { id: "INV-1", title: "Email único", rule: "Email único por usuario.", entities: ["User"], edition: "oss-core" },
        { id: "INV-COM", title: "Pago válido", rule: "Solo un checkout activo.", entities: ["BillingSubscription"], edition: "commercial" },
      ],
      security: {
        authStrategy: "JWT Bearer",
        rbacMatrix: [
          { role: "member", resource: "User", actions: ["read"], edition: "oss-core" },
          { role: "billing_admin", resource: "BillingSubscription", actions: ["manage"], edition: "commercial" },
        ],
      },
      infra: {
        healthCheckPath: "/health",
        envVars: [
          { name: "DATABASE_URL", required: true, example: "postgres://localhost/app", edition: "oss-core" },
          { name: "STRIPE_SECRET_KEY", required: true, example: "sk_test_123", edition: "commercial" },
        ],
        services: [
          { name: "postgres", image: "postgres:16-alpine", ports: ["5432:5432"], env: {}, edition: "oss-core" },
          { name: "clickhouse", image: "clickhouse/clickhouse-server:24", ports: ["8123:8123"], env: {}, edition: "commercial" },
        ],
      },
      adrs: [
        { id: "ADR-CORE", title: "Núcleo modular", decision: "Puertos", rationale: "OSS", edition: "oss-core" },
        { id: "ADR-BILLING", title: "Stripe", decision: "Cobro", rationale: "Comercial", edition: "commercial" },
      ],
    });
  }

  it("CL-01: sin distribution no emite sección de frontera ni altera nada en SPEC/MDD/AGENTS", () => {
    const plain = systemSpecGraphSchema.parse({
      projectName: "SoloComercial",
      entities: [{ name: "Order", fields: [{ name: "id", type: "UUID" }] }],
    });
    const b = compileSystemSpecBundle(plain);
    assert.equal(b.projection, undefined);
    assert.equal(b.specMd.includes("Distribución y Frontera"), false);
    assert.equal(b.mdd7Sections.includes("Frontera de Distribución"), false);
    assert.equal(b.agentsMd.includes("Edición:"), false);
  });

  it("CL-07, CL-15, CL-24: compilar oss-core elimina 100% los artefactos comerciales, mantiene 7 secciones MDD y AGENTS ≤ 60 líneas", () => {
    const b = compileSystemSpecBundle(openCoreSpec(), { edition: "oss-core" });
    assert.equal(b.projection?.edition.id, "oss-core");
    const joined = [
      b.specMd,
      b.mdd7Sections,
      b.openApiYaml,
      b.dataContract.content,
      b.mermaidEr,
      b.agentsMd,
      ...b.files.map((f) => f.content),
    ].join("\n");

    for (const forbidden of [
      "BillingSubscription",
      "billing_subscriptions",
      "stripe_customer_id",
      "STRIPE_SECRET_KEY",
      "clickhouse",
      "billing_admin",
      "billing-module",
      "scr-billing",
      "INV-COM",
      "ADR-BILLING",
      "commercial",
    ]) {
      assert.equal(joined.includes(forbidden), false, `Fuga comercial detectada en oss-core: ${forbidden}`);
    }

    // Mantiene extensión de puerto en MDD §2 sin crear sección ## 8.
    assert.match(b.mdd7Sections, /### Frontera de Distribución y Puntos de Extensión/);
    assert.match(b.mdd7Sections, /BillingHookPort/);
    const topSections = b.mdd7Sections.match(/^##\s+\d+\./gm) ?? [];
    assert.deepEqual(topSections, ["## 1.", "## 2.", "## 3.", "## 4.", "## 5.", "## 6.", "## 7."]);

    // AGENTS.md ≤ 60 líneas con edición y licencia
    const agentLines = b.agentsMd.trimEnd().split("\n");
    assert.ok(agentLines.length <= 60, `AGENTS.md excedió 60 líneas: ${agentLines.length}`);
    assert.match(b.agentsMd, /oss-core/);
    assert.match(b.agentsMd, /Apache-2\.0/);
  });

  it("CL-22: modo delta en commercial documenta extensiones de campos sobre User y contratos base heredados", () => {
    const b = compileSystemSpecBundle(openCoreSpec(), { edition: "commercial", mode: "delta" });
    assert.equal(b.projection?.effectiveMode, "delta");
    assert.match(b.specMd, /Extensiones sobre entidades base \(delta\)/);
    assert.match(b.specMd, /stripe_customer_id/);
    assert.match(b.specMd, /Contratos heredados del paquete base/);
    assert.match(b.specMd, /`User`/);
    assert.match(b.dataContract.content, /model BillingSubscription/);
    assert.equal(b.dataContract.content.includes("model User"), false);
  });
});
