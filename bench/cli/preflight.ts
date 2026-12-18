import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createSpindleBackendBench } from "../backend/mock-spindle-host";
import { createSpindleFrontendBench } from "../frontend/mock-frontend-host";
import { scanBackendBundle } from "../preflight/backend-scanner";
import { verifyBuildAndGitFreshness } from "../preflight/bundle-freshness";
import { validateManifestFile } from "../preflight/manifest-validator";

const repoDir = resolve(process.argv[2] ?? process.cwd());
const failures: string[] = [];
const warnings: string[] = [];

console.log(`[spindle-preflight] Auditing extension at ${repoDir}`);

// 1. Manifest validation
const manifestReport = await validateManifestFile(repoDir);
warnings.push(...manifestReport.warnings);
if (!manifestReport.valid || !manifestReport.manifest) {
  for (const err of manifestReport.errors) failures.push(`[manifest] ${err}`);
  printSummaryAndExit();
}
const manifest = manifestReport.manifest!;
console.log(
  `  [PASS] Manifest valid (${manifest.identifier} v${manifest.version}, permissions=${manifest.permissions.length}, privileged=${manifestReport.privilegedPermissions.length})`,
);

// 2. Build freshness & git dist/ trap check
const freshness = await verifyBuildAndGitFreshness(repoDir, manifest);
warnings.push(...freshness.warnings);
if (!freshness.ok) {
  for (const err of freshness.errors) failures.push(`[bundle] ${err}`);
} else {
  console.log(
    `  [PASS] Bundles exist & match src/ (${freshness.checkedTargets.map((t) => `${t.outPath}:${t.bytes}B`).join(", ")})`,
  );
}

// 3. Backend static security scanner
const backendRel = manifest.entry_backend || "dist/backend.js";
const backendAbs = resolve(repoDir, backendRel);
if (existsSync(backendAbs)) {
  const backendCode = await Bun.file(backendAbs).text();
  const scan = scanBackendBundle(backendCode, manifest);
  if (!scan.safe) {
    failures.push(
      `[scanner] Blocked backend capabilities in ${backendRel}: ${scan.blocked.join(", ")}`,
    );
  } else {
    console.log(
      `  [PASS] Backend security scan clean${scan.suppressedByCapabilities.length > 0 ? ` (suppressed via requested_capabilities: ${scan.suppressedByCapabilities.join(", ")})` : ""}`,
    );
  }
  if (scan.unusedDeclaredCapabilities.length > 0) {
    warnings.push(
      `Unused requested_capabilities in spindle.json: ${scan.unusedDeclaredCapabilities.join(", ")}`,
    );
  }
}

// 4. Backend sandbox smoke test (0-perm start -> live grant -> revoke -> re-grant)
if (existsSync(backendAbs)) {
  try {
    const coldBench = createSpindleBackendBench({
      manifest,
      repoDir,
      initialGrantMode: "none",
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    await coldBench.loadBackendModule(backendAbs, { keepSandbox: true });
    for (const perm of manifest.permissions) {
      coldBench.grantPermission(perm);
    }
    for (const perm of manifest.permissions) {
      coldBench.revokePermission(perm);
    }
    for (const perm of manifest.permissions) {
      coldBench.grantPermission(perm);
    }
    await coldBench.shutdown();
    console.log("  [PASS] Backend sandbox smoke load (0-perm startup + live grant/revoke/re-grant)");
  } catch (err) {
    failures.push(
      `[backend-smoke] ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// 5. Frontend DOMPurify, reload idempotency & teardown leak smoke test
const frontendRel = manifest.entry_frontend || "dist/frontend.js";
const frontendAbs = resolve(repoDir, frontendRel);
if (existsSync(frontendAbs)) {
  try {
    const feBench = createSpindleFrontendBench({
      manifest,
      strictSanitization: true,
      strictManifestPermissions: true,
    });
    await feBench.loadFrontendModule(frontendAbs);
    const firstReport = await feBench.unload();
    warnings.push(...feBench.warnings);
    if (!firstReport.clean) {
      failures.push(
        `[frontend-teardown-1] Leaked resources: intervals=${firstReport.leakedIntervals}, winListeners=[${firstReport.leakedWindowListeners.join(",")}], docListeners=[${firstReport.leakedDocumentListeners.join(",")}], errors=[${firstReport.teardownErrors.join(";")}]`,
      );
    }

    // Second load/unload cycle to verify reload idempotency
    await feBench.loadFrontendModule(frontendAbs);
    const secondReport = await feBench.unload();
    if (!secondReport.clean) {
      failures.push(
        `[frontend-teardown-2] Reload cycle leaked resources: intervals=${secondReport.leakedIntervals}, winListeners=[${secondReport.leakedWindowListeners.join(",")}], docListeners=[${secondReport.leakedDocumentListeners.join(",")}]`,
      );
    }
    if (firstReport.clean && secondReport.clean) {
      console.log("  [PASS] Frontend DOMPurify + double load/unload teardown leak audit clean");
    }
  } catch (err) {
    failures.push(
      `[frontend-smoke] ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// 6. Optional widget entry smoke test
const widgetRel = manifest.entry_frontend_widget;
if (widgetRel) {
  const widgetAbs = resolve(repoDir, widgetRel);
  if (existsSync(widgetAbs)) {
    try {
      const wBench = createSpindleFrontendBench({
        manifest,
        strictSanitization: true,
        strictManifestPermissions: true,
      });
      await wBench.loadWidgetModule(widgetAbs, {
        index: 0,
        title: manifest.name,
        width: 320,
        height: 400,
        chromeless: false,
      });
      const wReport = await wBench.unload();
      if (!wReport.clean) {
        failures.push(`[widget-teardown] Leaked resources in ${widgetRel}`);
      } else {
        console.log(`  [PASS] Widget bundle (${widgetRel}) smoke test clean`);
      }
    } catch (err) {
      failures.push(
        `[widget-smoke] ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

printSummaryAndExit();

function printSummaryAndExit(): never {
  if (warnings.length > 0) {
    console.warn("\n[spindle-preflight] Warnings:");
    for (const w of warnings) console.warn(`  ! ${w}`);
  }
  if (failures.length > 0) {
    console.error("\n[spindle-preflight] FAILED:");
    for (const f of failures) console.error(`  x ${f}`);
    process.exit(1);
  }
  console.log("\n[spindle-preflight] All pre-flight checks passed!");
  process.exit(0);
}
