import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatDocumentMarkdown } from "./format-document-markdown.js";

describe("formatDocumentMarkdown (Fase 5 — Oleada 5A bypass V2)", () => {
  it("preserva bloques compilados en V2 sin aplicar reparadores heurísticos v1", () => {
    const compiledV2 = [
      "# SPEC — Billing",
      "",
      "```sql",
      "CREATE TABLE orders (id UUID PRIMARY KEY, total NUMERIC NOT NULL);",
      "```",
      "",
      "```mermaid",
      "erDiagram",
      "  ORDER ||--o{ LINE_ITEM : contains",
      "```",
    ].join("\n");

    const out = formatDocumentMarkdown(compiledV2, { specEngineVersion: "V2" });
    assert.equal(out, compiledV2);
  });

  it("normaliza CRLF, quita fence markdown exterior y conserva doc-stamp en skipV1Repairers", () => {
    const stamp = "<!-- theforge-doc:created=2026-12-01T00:00:00Z -->";
    const wrapped = `${stamp}\r\n\`\`\`markdown\r\n# Título\r\n\r\n\r\nCuerpo\r\n\`\`\`\r\n`;
    const out = formatDocumentMarkdown(wrapped, { skipV1Repairers: true });
    assert.ok(out.includes(stamp));
    assert.ok(out.includes("# Título\n\nCuerpo"));
    assert.equal(out.includes("```markdown"), false);
  });
});
