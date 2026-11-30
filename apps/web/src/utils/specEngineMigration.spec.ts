import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SpecEngineMigrationPreview } from "@theforge/shared-types";
import {
  canOfferMigration,
  canSubmitMigration,
  clampProgress,
  describeMigrationPhase,
  describeMigrationStatus,
  formatEstimatedTokens,
  isMigrationActiveStatus,
  isMigrationTerminalStatus,
  isProjectMigrating,
  isProjectNameConfirmed,
  migrationBannerStorageKey,
  readMigrationBannerDismissed,
  shouldShowMigrationBanner,
  suggestMigrationMode,
  summarizeMigrationPreview,
  writeMigrationBannerDismissed,
} from "./specEngineMigration.js";

const preview: SpecEngineMigrationPreview = {
  eligible: true,
  blockers: [],
  warnings: ["Aviso"],
  stages: [
    { id: "a", ordinal: 1, hasMdd: true, hasPag: true, pagOlderThanMdd: true, entities: 3, endpoints: 5 },
    { id: "b", ordinal: 2, hasMdd: false, hasPag: false, pagOlderThanMdd: false, entities: 0, endpoints: 0 },
  ],
  hiddenDocuments: ["Blueprint"],
  staleDocuments: ["Tasks"],
  hasIntegrationLinks: false,
  estimatedTokens: 12400,
};

describe("specEngineMigration / estados", () => {
  it("distingue activos y terminales", () => {
    assert.equal(isMigrationActiveStatus("RUNNING"), true);
    assert.equal(isMigrationActiveStatus("PENDING"), true);
    assert.equal(isMigrationActiveStatus("SUCCEEDED"), false);
    assert.equal(isMigrationActiveStatus(undefined), false);
    assert.equal(isMigrationTerminalStatus("ROLLED_BACK"), true);
    assert.equal(isMigrationTerminalStatus("RUNNING"), false);
  });

  it("isProjectMigrating lee activeSpecEngineMigration", () => {
    assert.equal(isProjectMigrating({ activeSpecEngineMigration: { id: "m", status: "RUNNING", phase: "x" } }), true);
    assert.equal(isProjectMigrating({ activeSpecEngineMigration: null }), false);
    assert.equal(isProjectMigrating(null), false);
  });

  it("mapea fases y estados", () => {
    assert.equal(describeMigrationPhase("lift:2"), "Elevando la etapa 2 a SystemSpecGraph");
    assert.equal(describeMigrationPhase("persist"), "Guardando los cambios");
    assert.equal(describeMigrationPhase(""), "Preparando…");
    assert.equal(describeMigrationPhase("otra"), "otra");
    assert.equal(describeMigrationStatus("ROLLED_BACK"), "Revertida a V1");
    assert.equal(describeMigrationStatus("RUNNING"), "En curso");
  });

  it("clampProgress acota", () => {
    assert.equal(clampProgress(150), 100);
    assert.equal(clampProgress(-3), 0);
    assert.equal(clampProgress(41.6), 42);
    assert.equal(clampProgress(undefined), 0);
  });
});

describe("specEngineMigration / elegibilidad y botón", () => {
  it("canOfferMigration solo V1 no LEGACY sin migración activa", () => {
    assert.equal(canOfferMigration({ specEngineVersion: "V1", projectType: "NEW" }), true);
    assert.equal(canOfferMigration({ specEngineVersion: "V2", projectType: "NEW" }), false);
    assert.equal(canOfferMigration({ specEngineVersion: "V1", projectType: "LEGACY" }), false);
    assert.equal(canOfferMigration({ projectType: "NEW" }), false);
    assert.equal(
      canOfferMigration({
        specEngineVersion: "V1",
        projectType: "NEW",
        activeMigration: { id: "m", status: "PENDING", phase: "" },
      }),
      false,
    );
  });

  it("suggestMigrationMode sugiere clone con integración o compartido", () => {
    assert.equal(suggestMigrationMode({}), "in-place");
    assert.equal(suggestMigrationMode({ hasIntegrationLinks: true }), "clone");
    assert.equal(suggestMigrationMode({ shared: true }), "clone");
  });

  it("confirma el nombre tecleado", () => {
    assert.equal(isProjectNameConfirmed(" Mi App ", "Mi App"), true);
    assert.equal(isProjectNameConfirmed("mi app", "Mi App"), false);
    assert.equal(isProjectNameConfirmed("", ""), false);
  });

  it("canSubmitMigration exige elegible, nombre y no ocupado", () => {
    const base = { preview, typedName: "Mi App", projectName: "Mi App", busy: false };
    assert.equal(canSubmitMigration(base), true);
    assert.equal(canSubmitMigration({ ...base, busy: true }), false);
    assert.equal(canSubmitMigration({ ...base, typedName: "otro" }), false);
    assert.equal(canSubmitMigration({ ...base, preview: { eligible: false } }), false);
    assert.equal(canSubmitMigration({ ...base, preview: null }), false);
    // Clonar no toca el original: no exige el nombre, pero sí preview elegible y no ocupado.
    assert.equal(canSubmitMigration({ ...base, typedName: "", mode: "clone" }), true);
    assert.equal(canSubmitMigration({ ...base, typedName: "", mode: "in-place" }), false);
    assert.equal(canSubmitMigration({ ...base, mode: "clone", busy: true }), false);
    assert.equal(canSubmitMigration({ ...base, mode: "clone", preview: { eligible: false } }), false);
  });
});

describe("specEngineMigration / resumen", () => {
  it("resume la vista previa", () => {
    const s = summarizeMigrationPreview(preview);
    assert.equal(s.stageCount, 2);
    assert.equal(s.estimatedTokensLabel, "12,4 k");
    assert.deepEqual(s.stagesWithPagOlderThanMdd, [1]);
    assert.deepEqual(s.hidden, ["Blueprint"]);
    assert.deepEqual(s.stale, ["Tasks"]);
    assert.match(s.preserved[0]!, /Entidades \(3\), endpoints \(5\)/);
    assert.match(s.preserved[2]!, /1 de 2/);
  });

  it("formatea tokens", () => {
    assert.equal(formatEstimatedTokens(0), "—");
    assert.equal(formatEstimatedTokens(850), "850");
  });
});

describe("specEngineMigration / banner", () => {
  function memoryStorage() {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  }

  it("persiste y lee el descarte", () => {
    const st = memoryStorage();
    assert.equal(readMigrationBannerDismissed("p1", st), false);
    writeMigrationBannerDismissed("p1", st);
    assert.equal(readMigrationBannerDismissed("p1", st), true);
    assert.equal(readMigrationBannerDismissed("p2", st), false);
    assert.match(migrationBannerStorageKey("p1"), /p1$/);
  });

  it("tolera storage que lanza o ausente", () => {
    const boom = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    assert.equal(readMigrationBannerDismissed("p", boom), false);
    assert.doesNotThrow(() => writeMigrationBannerDismissed("p", boom));
    assert.equal(readMigrationBannerDismissed("p", null), false);
  });

  it("shouldShowMigrationBanner respeta el descarte", () => {
    const input = { specEngineVersion: "V1" as const, projectType: "NEW", dismissed: false };
    assert.equal(shouldShowMigrationBanner(input), true);
    assert.equal(shouldShowMigrationBanner({ ...input, dismissed: true }), false);
    assert.equal(shouldShowMigrationBanner({ ...input, projectType: "LEGACY" }), false);
  });
});
