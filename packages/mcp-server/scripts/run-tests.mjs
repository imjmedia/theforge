import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectSpecFiles(dir, relativeTo = pkgRoot) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSpecFiles(fullPath, relativeTo));
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".spec.ts")) {
      files.push(path.relative(relativeTo, fullPath));
    }
  }
  return files;
}

const specFiles = collectSpecFiles(path.join(pkgRoot, "src"));
const result = spawnSync(
  process.execPath,
  ["--import", "tsx", "--test", ...specFiles, ...process.argv.slice(2)],
  { stdio: "inherit", cwd: pkgRoot },
);
process.exit(result.status ?? 1);
