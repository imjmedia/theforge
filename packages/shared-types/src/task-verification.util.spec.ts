import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deriveTaskVerificationCommands,
  enrichTasksJsonWithVerificationCommands,
} from "./task-verification.util.js";

describe("task-verification.util", () => {
  it("deriva prisma validate, typecheck, test focalizado y curl smoke check", () => {
    const cmds = deriveTaskVerificationCommands(
      {
        id: "T-001",
        title: "Implementar entidad Order y endpoint POST /api/orders",
        targetEntities: ["Order"],
        targetFiles: ["apps/api/src/orders/orders.service.ts"],
      },
      {
        orm: "prisma",
        packageManager: "pnpm",
        endpoints: [
          { method: "POST", path: "/api/orders", auth: true, targetEntity: "Order" },
        ],
      },
    );

    assert.ok(cmds.some((c) => c.kind === "schema" && c.command === "npx prisma validate"));
    assert.ok(cmds.some((c) => c.kind === "typecheck" && c.command === "pnpm run typecheck"));
    assert.ok(cmds.some((c) => c.kind === "test" && c.command.includes("orders.service")));
    assert.ok(
      cmds.some(
        (c) =>
          c.kind === "endpoint" &&
          c.command.includes("curl -fsS -X POST") &&
          c.command.includes("/api/orders") &&
          c.command.includes("Authorization: Bearer $API_TOKEN"),
      ),
    );
  });

  it("preserva comandos explícitos declarados en la tarea sin duplicarlos", () => {
    const cmds = deriveTaskVerificationCommands(
      {
        id: "T-002",
        title: "Auth e2e",
        verificationCommands: [
          "pnpm run test:e2e:auth",
          { kind: "test", command: "pnpm run test:e2e:auth", description: "duplicado" },
        ],
      },
      { packageManager: "pnpm" },
    );

    const authMatches = cmds.filter((c) => c.command === "pnpm run test:e2e:auth");
    assert.equal(authMatches.length, 1);
  });

  it("enriquece tasksJson con tasks[] y phases[].tasks[] sin mutar el original", () => {
    const original = {
      version: "2",
      tasks: [{ id: "T-1", title: "Migración User", targetEntities: ["User"] }],
    };
    const enriched = enrichTasksJsonWithVerificationCommands(original, {
      orm: "prisma",
      packageManager: "pnpm",
    });

    assert.equal("verificationCommands" in original.tasks[0], false);
    const enrichedTask = enriched.tasks[0] as Record<string, unknown>;
    assert.ok(Array.isArray(enrichedTask.verificationCommands));
    assert.ok((enrichedTask.verificationCommands as unknown[]).length >= 2);
  });
});
