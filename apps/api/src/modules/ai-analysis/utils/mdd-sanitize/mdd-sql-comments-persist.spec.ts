/**
 * Un bloque ```sql ya formateado, con comentarios `--` (incluso con `;`), debe sobrevivir intacto al pipeline de
 * persistencia: antes se colapsaba y se re-expandía, perdiendo columnas (`dek_envuelta`) y dejando restos de comentarios.
 */
import { it } from "node:test";
import assert from "node:assert/strict";
import { prepareMddMarkdownForPersist, applyPreDeliveryGateFixes } from "./persist-pipeline.js";
const sql = ["CREATE TABLE documentos (","  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),","  tamano_bytes BIGINT NOT NULL, -- máximo 100 MB","  dek_envuelta BYTEA,","  estado VARCHAR(16) NOT NULL DEFAULT 'subido'",");","","CREATE TABLE registro_uso (","  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,","  motivo_codigo VARCHAR(64), -- código de catálogo; nunca texto libre","  id_correlacion VARCHAR(64) NOT NULL,","  actor_tipo VARCHAR(16) NOT NULL, -- usuario, administrador, anónimo o sistema","  CONSTRAINT chk_actor CHECK (actor_tipo IN ('usuario', 'sistema'))",");"].join("\n");
const md = `# MDD\n\n## 1. Contexto\n\nTexto.\n\n## 3. Modelo de Datos\n\nIntro.\n\n\`\`\`sql\n${sql}\n\`\`\`\n\n## 4. Contratos de API\n\n| Método | Ruta | Descripción | Auth | Entidad |\n| :-- | :-- | :-- | :-- | :-- |\n| GET | \`/x\` | y | Pública | — |\n`;
it("persist conserva SQL", () => {
  for (const [n, out] of [["persist", prepareMddMarkdownForPersist(md)], ["predelivery", applyPreDeliveryGateFixes(md)]] as const) {
    assert.match(out, /dek_envuelta BYTEA,/, n);
    assert.match(out, /-- código de catálogo; nunca texto libre/, n);
    assert.match(out, /CONSTRAINT chk_actor CHECK/, n);
  }
});
