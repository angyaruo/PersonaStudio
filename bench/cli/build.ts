import { resolve } from "node:path";
import { runLumiverseBuild } from "../preflight/bundle-freshness";
import { validateManifestFile } from "../preflight/manifest-validator";

const repoDir = resolve(process.argv[2] ?? process.cwd());
const report = await validateManifestFile(repoDir);

if (!report.valid || !report.manifest) {
  console.error("[spindle-build] Manifest validation failed:");
  for (const err of report.errors) console.error(`  - ${err}`);
  process.exit(1);
}

const { built } = await runLumiverseBuild(repoDir, report.manifest);
if (built.length === 0) {
  console.log("[spindle-build] No src/backend.ts, src/frontend.ts, or src/widget.ts found to build.");
} else {
  for (const item of built) {
    console.log(`[spindle-build] Built ${item.kind} -> ${item.outRel} (${item.bytes} bytes)`);
  }
}
