#!/usr/bin/env node
/**
 * Provisionamento idempotente do Cloudflare Delivery Worker (@ghost/delivery-worker):
 * - Verifica autenticação Wrangler
 * - Cria wrangler.personal.jsonc a partir do exemplo (se não existir)
 * - Cria o bucket R2 configurado em MEDIA
 * - Define os secrets via stdin (`wrangler secret put`)
 * - Faz o deploy com `--config wrangler.personal.jsonc`
 */

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WORKER_DIR = resolve(__dirname, "..");
const EXAMPLE_CFG = resolve(WORKER_DIR, "wrangler.personal.jsonc.example");
const PERSONAL_CFG = resolve(WORKER_DIR, "wrangler.personal.jsonc");
const COGSEND_WRANGLER = "C:\\Dev\\cogsend\\node_modules\\.bin\\wrangler.cmd";

const DRY_RUN = process.argv.includes("--dry-run");

function resolveWranglerBin() {
  const probe = spawnSync("wrangler", ["--version"], { encoding: "utf8", shell: true });
  if (probe.status === 0) return "wrangler";
  if (existsSync(COGSEND_WRANGLER)) return COGSEND_WRANGLER;
  return "npx wrangler";
}

function runWrangler(bin, args, opts = {}) {
  const res = spawnSync(bin, args, {
    cwd: WORKER_DIR,
    encoding: "utf8",
    shell: true,
    input: opts.input,
  });
  return res;
}

function stripJsonComments(raw) {
  return raw
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
}

function readBucketName(cfgPath) {
  const raw = stripJsonComments(readFileSync(cfgPath, "utf8"));
  const parsed = JSON.parse(raw);
  return parsed?.r2_buckets?.[0]?.bucket_name || "ghost-media";
}

function secretValue(name) {
  const fromEnv = process.env[name]?.trim();
  if (fromEnv) return fromEnv;
  if (
    name === "INTERNAL_TICK_SECRET" ||
    name === "MEDIA_SIGNING_SECRET" ||
    name === "API_KEY_HMAC_SECRET"
  ) {
    return randomBytes(32).toString("hex");
  }
  return null;
}

function main() {
  const wrangler = resolveWranglerBin();
  console.log(`[setup-cf] Wrangler: ${wrangler}${DRY_RUN ? " (dry-run)" : ""}`);

  if (DRY_RUN) {
    if (!existsSync(EXAMPLE_CFG)) {
      throw new Error(`Missing ${EXAMPLE_CFG}`);
    }
    const bucket = readBucketName(existsSync(PERSONAL_CFG) ? PERSONAL_CFG : EXAMPLE_CFG);
    console.log(`[setup-cf] Dry-run OK. Target R2 bucket: ${bucket}`);
    console.log("[setup-cf] Required external env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY");
    console.log("[setup-cf] Auto-generated if unset: INTERNAL_TICK_SECRET, MEDIA_SIGNING_SECRET, API_KEY_HMAC_SECRET");
    return;
  }

  const whoami = runWrangler(wrangler, ["whoami"]);
  if (whoami.status !== 0) {
    console.error("[setup-cf] Cloudflare authentication required.");
    console.error("Run `wrangler login` or set CLOUDFLARE_API_TOKEN before running setup:cf.");
    process.exit(1);
  }

  if (!existsSync(PERSONAL_CFG)) {
    copyFileSync(EXAMPLE_CFG, PERSONAL_CFG);
    console.log("[setup-cf] Created wrangler.personal.jsonc from example.");
  }

  const bucketName = readBucketName(PERSONAL_CFG);
  const r2 = runWrangler(wrangler, ["r2", "bucket", "create", bucketName]);
  const r2Out = `${r2.stdout ?? ""}\n${r2.stderr ?? ""}`;
  if (r2.status !== 0 && !/already exists/i.test(r2Out)) {
    console.error(`[setup-cf] Failed to create R2 bucket '${bucketName}':\n${r2Out}`);
    process.exit(1);
  }
  console.log(`[setup-cf] R2 bucket ready: ${bucketName}`);

  const requiredSecrets = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "INTERNAL_TICK_SECRET",
    "MEDIA_SIGNING_SECRET",
    "API_KEY_HMAC_SECRET",
  ];

  for (const name of requiredSecrets) {
    const val = secretValue(name);
    if (!val) {
      console.error(`[setup-cf] Missing required env var ${name} for wrangler secret put.`);
      process.exit(1);
    }
    const put = runWrangler(wrangler, ["secret", "put", name, "--config", PERSONAL_CFG], {
      input: `${val}\n`,
    });
    if (put.status !== 0) {
      console.error(`[setup-cf] Failed to set secret ${name}:\n${put.stderr || put.stdout}`);
      process.exit(1);
    }
    console.log(`[setup-cf] Secret set: ${name}`);
  }

  const deploy = runWrangler(wrangler, ["deploy", "--config", PERSONAL_CFG]);
  if (deploy.status !== 0) {
    console.error(`[setup-cf] Deploy failed:\n${deploy.stderr || deploy.stdout}`);
    process.exit(1);
  }
  console.log("[setup-cf] Worker deployed successfully.");
}

main();
