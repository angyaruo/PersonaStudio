import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { SpindleManifest } from "lumiverse-spindle-types";
import { resolveWithin } from "./manifest-validator";

export interface BuildTargetInfo {
  kind: "backend" | "frontend" | "widget";
  srcRel: string;
  outRel: string;
  target: "bun" | "browser";
  minify: boolean;
}

export interface BundleFreshnessReport {
  ok: boolean;
  prebuiltInGit: boolean;
  trackedDistFiles: string[];
  checkedTargets: Array<{
    kind: "backend" | "frontend" | "widget";
    srcPath: string;
    outPath: string;
    exists: boolean;
    fresh: boolean;
    bytes: number;
  }>;
  errors: string[];
  warnings: string[];
}

export function resolveBuildTargets(repoDir: string, manifest: SpindleManifest): BuildTargetInfo[] {
  const targets: BuildTargetInfo[] = [];
  const backendOut = manifest.entry_backend || "dist/backend.js";
  const frontendOut = manifest.entry_frontend || "dist/frontend.js";
  const widgetOut = manifest.entry_frontend_widget;

  if (existsSync(resolve(repoDir, "src/backend.ts"))) {
    targets.push({
      kind: "backend",
      srcRel: "src/backend.ts",
      outRel: backendOut,
      target: "bun",
      minify: false,
    });
  }
  if (existsSync(resolve(repoDir, "src/frontend.ts"))) {
    targets.push({
      kind: "frontend",
      srcRel: "src/frontend.ts",
      outRel: frontendOut,
      target: "browser",
      minify: false,
    });
  }
  if (widgetOut && existsSync(resolve(repoDir, "src/widget.ts"))) {
    targets.push({
      kind: "widget",
      srcRel: "src/widget.ts",
      outRel: widgetOut,
      target: "browser",
      minify: true,
    });
  }
  return targets;
}

export async function runLumiverseBuild(repoDir: string, manifest: SpindleManifest): Promise<{
  built: Array<{ kind: string; outRel: string; bytes: number }>;
}> {
  const targets = resolveBuildTargets(repoDir, manifest);
  const built: Array<{ kind: string; outRel: string; bytes: number }> = [];

  for (const t of targets) {
    const srcAbs = resolveWithin(repoDir, t.srcRel, `source:${t.kind}`);
    const outAbs = resolveWithin(repoDir, t.outRel, `entry_${t.kind}`);
    mkdirSync(resolve(outAbs, ".."), { recursive: true });

    const cmd = ["bun", "build", srcAbs, "--outfile", outAbs, "--target", t.target];
    if (t.minify) cmd.push("--minify");

    const proc = Bun.spawnSync({ cmd, cwd: repoDir, stdout: "pipe", stderr: "pipe" });
    if (proc.exitCode !== 0) {
      const errMsg = proc.stderr.toString().trim() || proc.stdout.toString().trim();
      throw new Error(`bun build failed for ${t.srcRel}: ${errMsg}`);
    }
    built.push({
      kind: t.kind,
      outRel: t.outRel,
      bytes: Bun.file(outAbs).size,
    });
  }
  return { built };
}

export function listTrackedDistFiles(repoDir: string): string[] {
  if (!existsSync(resolve(repoDir, ".git"))) return [];
  const ls = Bun.spawnSync({
    cmd: ["git", "ls-files", "dist"],
    cwd: repoDir,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ls.exitCode !== 0) return [];
  return ls.stdout
    .toString()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function verifyBuildAndGitFreshness(
  repoDir: string,
  manifest: SpindleManifest,
): Promise<BundleFreshnessReport> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const targets = resolveBuildTargets(repoDir, manifest);
  const trackedDistFiles = listTrackedDistFiles(repoDir);
  const prebuiltInGit = trackedDistFiles.length > 0;
  const checkedTargets: BundleFreshnessReport["checkedTargets"] = [];

  if (targets.length === 0) {
    const backendEntry = manifest.entry_backend || "dist/backend.js";
    const frontendEntry = manifest.entry_frontend || "dist/frontend.js";
    if (!existsSync(resolve(repoDir, backendEntry)) && !existsSync(resolve(repoDir, frontendEntry))) {
      errors.push("No src/*.ts entrypoints and no dist/*.js bundles exist.");
    }
    return {
      ok: errors.length === 0,
      prebuiltInGit,
      trackedDistFiles,
      checkedTargets,
      errors,
      warnings,
    };
  }

  const tempDir = mkdtempSync(join(tmpdir(), "spindle-freshness-"));
  try {
    for (const t of targets) {
      const srcAbs = resolveWithin(repoDir, t.srcRel, `source:${t.kind}`);
      const outAbs = resolveWithin(repoDir, t.outRel, `entry_${t.kind}`);
      const exists = existsSync(outAbs);

      if (!exists) {
        errors.push(`Missing compiled bundle "${t.outRel}" for "${t.srcRel}". Run "bun run build".`);
        if (prebuiltInGit) {
          errors.push(
            `CRITICAL prebuilt trap: git tracks dist/ files (${trackedDistFiles.join(", ")}), so Lumiverse will SKIP "bun build" on install and fail because "${t.outRel}" is missing!`,
          );
        }
        checkedTargets.push({
          kind: t.kind,
          srcPath: t.srcRel,
          outPath: t.outRel,
          exists: false,
          fresh: false,
          bytes: 0,
        });
        continue;
      }

      const tempOut = join(tempDir, `${t.kind}.js`);
      const cmd = ["bun", "build", srcAbs, "--outfile", tempOut, "--target", t.target];
      if (t.minify) cmd.push("--minify");
      const proc = Bun.spawnSync({ cmd, cwd: repoDir, stdout: "pipe", stderr: "pipe" });
      if (proc.exitCode !== 0) {
        errors.push(`Rebuild check failed for ${t.srcRel}: ${proc.stderr.toString().trim()}`);
        checkedTargets.push({
          kind: t.kind,
          srcPath: t.srcRel,
          outPath: t.outRel,
          exists: true,
          fresh: false,
          bytes: Bun.file(outAbs).size,
        });
        continue;
      }

      const diskBytes = await Bun.file(outAbs).text();
      const rebuiltBytes = await Bun.file(tempOut).text();
      const fresh = diskBytes === rebuiltBytes;
      if (!fresh) {
        errors.push(
          `Stale bundle "${t.outRel}": does not match current "${t.srcRel}". Run "bun run build" before pushing.`,
        );
      }
      if (prebuiltInGit && !trackedDistFiles.includes(t.outRel.replace(/\\/g, "/"))) {
        errors.push(
          `Git prebuilt mismatch: some dist/ files are tracked by git (${trackedDistFiles.join(", ")}), so Lumiverse skips building "${t.outRel}", yet "${t.outRel}" is NOT tracked in git.`,
        );
      }

      checkedTargets.push({
        kind: t.kind,
        srcPath: t.srcRel,
        outPath: t.outRel,
        exists: true,
        fresh,
        bytes: Bun.file(outAbs).size,
      });
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  return {
    ok: errors.length === 0,
    prebuiltInGit,
    trackedDistFiles,
    checkedTargets,
    errors,
    warnings,
  };
}
