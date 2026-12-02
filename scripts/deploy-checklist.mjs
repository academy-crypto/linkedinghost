import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

/**
 * 1. Extrai o schema de colunas de todas as migrations SQL em ordem.
 */
export function extractSchemaFromMigrations(migrationsDir = join(ROOT_DIR, "supabase", "migrations")) {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const tables = {};

  for (const file of files) {
    const content = readFileSync(join(migrationsDir, file), "utf-8");

    // create table public.xxx ( ... )
    const createTableRegex = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\n\);/gi;
    let match;
    while ((match = createTableRegex.exec(content)) !== null) {
      const tableName = match[1].toLowerCase();
      if (!tables[tableName]) {
        tables[tableName] = new Set();
      }
      const body = match[2];
      const lines = body.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (
          !trimmed ||
          trimmed.startsWith("--") ||
          /^(constraint|primary\s+key|foreign\s+key|check|unique)\b/i.test(trimmed)
        ) {
          continue;
        }
        const colMatch = trimmed.match(/^([a-zA-Z0-9_]+)\s+/);
        if (colMatch) {
          tables[tableName].add(colMatch[1].toLowerCase());
        }
      }
    }

    // alter table public.xxx ...; (suporta múltiplos add column, if not exists, etc.)
    const alterTableRegex = /alter\s+table\s+(?:only\s+)?(?:public\.)?([a-zA-Z0-9_]+)([\s\S]*?);/gi;
    while ((match = alterTableRegex.exec(content)) !== null) {
      const tableName = match[1].toLowerCase();
      const alterBody = match[2];
      if (!tables[tableName]) {
        tables[tableName] = new Set();
      }

      const addColRegex = /(?:add\s+column|add)\s+(?:if\s+not\s+exists\s+)?([a-zA-Z0-9_]+)/gi;
      let colMatch;
      while ((colMatch = addColRegex.exec(alterBody)) !== null) {
        const colName = colMatch[1].toLowerCase();
        if (!/^(constraint|primary|foreign|check|unique)$/i.test(colName)) {
          tables[tableName].add(colName);
        }
      }
    }
  }

  return tables;
}

/**
 * 1b. Checa se colunas referenciadas nas Edge Functions existem nas migrations.
 */
export function checkEdgeFunctionColumns(functionsDir = join(ROOT_DIR, "supabase", "functions"), schema = null) {
  if (!schema) schema = extractSchemaFromMigrations();
  const errors = [];

  const functionDirs = readdirSync(functionsDir).filter((f) => {
    try {
      return statSync(join(functionsDir, f)).isDirectory() && f !== "_shared";
    } catch {
      return false;
    }
  });

  for (const func of functionDirs) {
    const indexPath = join(functionsDir, func, "index.ts");
    let content;
    try {
      content = readFileSync(indexPath, "utf-8");
    } catch {
      continue;
    }

    // Encontra blocos .from("table").select/insert/update/eq (ignora `.storage.from("bucket")`)
    const fromRegex = /\.from\(["']([a-zA-Z0-9_]+)["']\)([\s\S]*?)(?=(?:\.from\(|Deno\.serve|const\s+|function\s+|\n\s*return|\n\s*let|\n\s*if|\Z))/g;
    let fromMatch;
    while ((fromMatch = fromRegex.exec(content)) !== null) {
      const beforeFrom = content.slice(Math.max(0, fromMatch.index - 12), fromMatch.index);
      if (/\.storage\s*$/.test(beforeFrom)) continue;
      const table = fromMatch[1].toLowerCase();
      const chain = fromMatch[2];

      // Se a tabela não foi encontrada nas migrations
      if (!schema[table]) {
        errors.push({
          file: `supabase/functions/${func}/index.ts`,
          table,
          column: "*",
          message: `Tabela "${table}" referenciada na Edge Function mas não encontrada nas migrations`,
        });
        continue;
      }

      const validCols = schema[table];

      // .select("col1, col2, col3")
      const selectMatches = chain.matchAll(/\.select\(["']([^"']+)["']\)/g);
      for (const sel of selectMatches) {
        const cols = sel[1].split(",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean);
        for (const col of cols) {
          if (col === "*" || col.includes("(") || col.includes(")")) continue;
          if (!validCols.has(col.toLowerCase())) {
            errors.push({
              file: `supabase/functions/${func}/index.ts`,
              table,
              column: col,
              message: `Coluna "${col}" na tabela "${table}" não existe nas migrations. Colunas conhecidas: ${[...validCols].join(", ")}`,
            });
          }
        }
      }

      // .eq("col", ...)
      const eqMatches = chain.matchAll(/\.eq\(["']([a-zA-Z0-9_]+)["']/g);
      for (const eq of eqMatches) {
        const col = eq[1].toLowerCase();
        if (!validCols.has(col)) {
          errors.push({
            file: `supabase/functions/${func}/index.ts`,
            table,
            column: col,
            message: `Coluna "${col}" em .eq() na tabela "${table}" não existe nas migrations`,
          });
        }
      }

      // .update({ col: ... }) ou .insert({ col: ... })
      const mutationMatches = chain.matchAll(/\.(?:insert|update)\(\s*\{([\s\S]*?)\}\s*\)/g);
      for (const mut of mutationMatches) {
        const objBody = mut[1];
        const propMatches = objBody.matchAll(/([a-zA-Z0-9_]+)\s*:/g);
        for (const prop of propMatches) {
          const col = prop[1].toLowerCase();
          if (!validCols.has(col)) {
            errors.push({
              file: `supabase/functions/${func}/index.ts`,
              table,
              column: col,
              message: `Coluna "${col}" em mutação na tabela "${table}" não existe nas migrations`,
            });
          }
        }
      }
    }
  }

  return errors;
}

/**
 * 2. Checa se todas as variáveis VITE_* usadas em apps/desktop/src existem em .env.example.
 */
export function checkFrontendEnvVars(
  desktopSrcDir = join(ROOT_DIR, "apps", "desktop", "src"),
  envExamplePath = join(ROOT_DIR, ".env.example"),
) {
  const errors = [];
  const envContent = readFileSync(envExamplePath, "utf-8");
  const declaredEnvs = new Set();
  const envRegex = /\b(VITE_[A-Z0-9_]+)\b/g;
  let envMatch;
  while ((envMatch = envRegex.exec(envContent)) !== null) {
    declaredEnvs.add(envMatch[1]);
  }

  function scanDir(dir) {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        scanDir(full);
      } else if (
        (entry.endsWith(".ts") || entry.endsWith(".tsx")) &&
        !entry.endsWith(".test.ts") &&
        !entry.endsWith(".test.tsx")
      ) {
        const code = readFileSync(full, "utf-8");
        let m;
        const codeEnvRegex = /\b(VITE_[A-Z0-9_]+)\b/g;
        while ((m = codeEnvRegex.exec(code)) !== null) {
          const varName = m[1];
          if (!declaredEnvs.has(varName)) {
            errors.push({
              file: full.replace(ROOT_DIR, "").replace(/^[/\\]/, ""),
              varName,
              message: `Variável de ambiente "${varName}" utilizada no código fonte não está documentada em .env.example`,
            });
          }
        }
      }
    }
  }

  scanDir(desktopSrcDir);
  return errors;
}

/**
 * 3. Checa se o redirect_uri do front bate com a Edge Function de callback.
 */
export function checkRedirectUri(
  frontConnectPath = join(ROOT_DIR, "apps", "desktop", "src", "lib", "linkedinConnect.ts"),
  callbackFunctionPath = join(ROOT_DIR, "supabase", "functions", "linkedin-oauth-callback", "index.ts"),
) {
  const errors = [];
  const frontCode = readFileSync(frontConnectPath, "utf-8");
  const backCode = readFileSync(callbackFunctionPath, "utf-8");

  const expectedCallbackPath = "/functions/v1/linkedin-oauth-callback";

  // Front não pode apontar para /oauth/linkedin/callback (rota SPA quebrada)
  if (frontCode.includes("/oauth/linkedin/callback")) {
    errors.push({
      file: "apps/desktop/src/lib/linkedinConnect.ts",
      message: `Frontend ainda contém a rota quebrada "/oauth/linkedin/callback". Deve usar "${expectedCallbackPath}"`,
    });
  }

  // Front deve conter o caminho da Edge Function
  if (!frontCode.includes(expectedCallbackPath)) {
    errors.push({
      file: "apps/desktop/src/lib/linkedinConnect.ts",
      message: `Frontend não contém o caminho esperado da Edge Function ("${expectedCallbackPath}")`,
    });
  }

  // Back deve esperar o mesmo caminho
  if (!backCode.includes(expectedCallbackPath)) {
    errors.push({
      file: "supabase/functions/linkedin-oauth-callback/index.ts",
      message: `Edge Function de callback não define o REDIRECT_URI esperado com "${expectedCallbackPath}"`,
    });
  }

  return errors;
}

/**
 * 4. Checa se as funções que precisam de --no-verify-jwt estão em config.toml.
 */
export function checkVerifyJwtConfig(
  configTomlPath = join(ROOT_DIR, "supabase", "config.toml"),
  functionsDir = join(ROOT_DIR, "supabase", "functions"),
) {
  const errors = [];
  const configContent = readFileSync(configTomlPath, "utf-8");

  const functionDirs = readdirSync(functionsDir).filter((f) => {
    try {
      return statSync(join(functionsDir, f)).isDirectory() && f !== "_shared";
    } catch {
      return false;
    }
  });

  for (const func of functionDirs) {
    const indexPath = join(functionsDir, func, "index.ts");
    let code;
    try {
      code = readFileSync(indexPath, "utf-8");
    } catch {
      continue;
    }

    // Se o código declara explicitamente --no-verify-jwt
    if (code.includes("--no-verify-jwt")) {
      const sectionRegex = new RegExp(`\\[functions\\.${func}\\][\\s\\S]*?verify_jwt\\s*=\\s*false`, "i");
      if (!sectionRegex.test(configContent)) {
        errors.push({
          file: "supabase/config.toml",
          function: func,
          message: `Função "${func}" declara "--no-verify-jwt" mas não possui [functions.${func}] verify_jwt = false configurado em config.toml`,
        });
      }
    }
  }

  return errors;
}

/**
 * Executa todas as checagens e reporta o status.
 */
export function runDeployChecklist() {
  console.log("🔍 Iniciando Checklist de Deploy Automatizado (Fase 8 / Anti-Regressão)...\n");

  let totalErrors = 0;

  // 1. Colunas Edge Functions
  console.log("1. Verificando consistência de colunas entre Edge Functions e Migrations SQL...");
  const colErrors = checkEdgeFunctionColumns();
  if (colErrors.length > 0) {
    totalErrors += colErrors.length;
    console.error(`❌ ${colErrors.length} erro(s) de colunas encontrado(s):`);
    for (const err of colErrors) {
      console.error(`   - [${err.file}] ${err.message}`);
    }
  } else {
    console.log("   ✅ Todas as colunas referenciadas existem no schema das migrations.");
  }

  // 2. Env Vars VITE_*
  console.log("\n2. Verificando variáveis de ambiente VITE_* contra .env.example...");
  const envErrors = checkFrontendEnvVars();
  if (envErrors.length > 0) {
    totalErrors += envErrors.length;
    console.error(`❌ ${envErrors.length} erro(s) de env vars encontrado(s):`);
    for (const err of envErrors) {
      console.error(`   - [${err.file}] ${err.message}`);
    }
  } else {
    console.log("   ✅ Todas as variáveis VITE_* utilizadas constam em .env.example.");
  }

  // 3. redirect_uri OAuth
  console.log("\n3. Verificando contrato de redirect_uri do OAuth LinkedIn...");
  const redirectErrors = checkRedirectUri();
  if (redirectErrors.length > 0) {
    totalErrors += redirectErrors.length;
    console.error(`❌ ${redirectErrors.length} erro(s) de redirect_uri encontrado(s):`);
    for (const err of redirectErrors) {
      console.error(`   - [${err.file}] ${err.message}`);
    }
  } else {
    console.log("   ✅ redirect_uri do front bate perfeitamente com a Edge Function de callback.");
  }

  // 4. verify_jwt em config.toml
  console.log("\n4. Verificando configuração de verify_jwt em supabase/config.toml...");
  const jwtErrors = checkVerifyJwtConfig();
  if (jwtErrors.length > 0) {
    totalErrors += jwtErrors.length;
    console.error(`❌ ${jwtErrors.length} erro(s) de verify_jwt encontrado(s):`);
    for (const err of jwtErrors) {
      console.error(`   - [${err.file}] ${err.message}`);
    }
  } else {
    console.log("   ✅ Todas as funções que exigem --no-verify-jwt estão configuradas em config.toml.");
  }

  console.log("\n--------------------------------------------------");
  if (totalErrors > 0) {
    console.error(`❌ CHECKLIST DE DEPLOY FALHOU COM ${totalErrors} ERRO(S).`);
    return false;
  } else {
    console.log("✨ CHECKLIST DE DEPLOY CONCLUÍDO COM 100% DE SUCESSO. SEGURO PARA DEPLOY.");
    return true;
  }
}

// Se executado diretamente via CLI
if (process.argv[1] && process.argv[1].endsWith("deploy-checklist.mjs")) {
  const success = runDeployChecklist();
  if (!success) {
    process.exit(1);
  }
}
