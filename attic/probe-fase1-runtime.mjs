// ============================================================
// Prova de runtime da Fase 1 — "o agendamento saiu do cliente".
//
// Responde aos três critérios de aceite que a fase exige, e diz explicitamente
// onde NÃO conseguiu provar.
//
//   A) Com a app desktop fechada, uma entrada `scheduled` vencida é publicada
//      dentro de um ciclo do cron (pg_cron -> pg_net -> publish-scheduled).
//   B) Existe uma linha em `publish_attempts` com triggered_by = 'scheduled' e
//      actor_user_id IS NULL para essa publicação.
//   C) Com duas (na verdade seis) instâncias do cron a correr em paralelo,
//      sai UM post, não dois.
//
// O que este script NÃO pode provar, e di-lo em vez de o disfarçar: que o post
// aparece de facto no perfil de alguém. Não existe nenhuma ligação LinkedIn
// estabelecida no projeto remoto (0 linhas em `integration_connections`, 0
// tokens no Vault), portanto o acesso ao LinkedIn falha sempre e o desfecho
// observável é `failed`. O que se prova é o MECANISMO — reivindicação atómica,
// ciclo, registo de auditoria e ausência de duplicação. A publicação real exige
// um token emitido pelo LinkedIn, que só um humano com a conta ligada obtém.
//
// Porque Node e não PowerShell: um segredo não pode ser interpolado nem passar
// por arrays em comandos nativos — foi essa classe de bug que truncou um JWT numa
// sessão anterior desta linha de trabalho. Aqui o segredo é lido do ficheiro para
// memória e enviado por header, sem nunca tocar a linha de comando.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const WS = "5f1e0000-0000-4000-8000-0000000000f1";

/**
 * Invocação do CLI do Supabase.
 *
 * `supabase` no PATH é um shim PowerShell (`supabase.ps1`), e um shim não é
 * executável por spawn directo — foi o ENOENT da primeira execução. Também não se
 * usa `shell: true` para o contornar: isso passaria a interpolar argumentos por
 * uma shell, que é precisamente a via que já truncou um JWT nesta linha de
 * trabalho. A solução é chamar o ficheiro .js que o shim chama, com
 * `process.execPath`, sem shell nenhuma pelo meio.
 *
 * O caminho deriva de onde o shim está (ao lado do `node` que corre isto) em vez
 * de ficar cravado: o CLI está instalado globalmente, não no `node_modules` do
 * repositório.
 */
const SUPABASE_JS = join(dirname(process.execPath), "node_modules", "supabase", "dist", "supabase.js");

if (!existsSync(SUPABASE_JS)) {
  console.log(`RESULTADO: INCONCLUSIVO — CLI do Supabase não encontrado em ${SUPABASE_JS}`);
  process.exit(0);
}

function supabase(args) {
  return execFileSync(process.execPath, [SUPABASE_JS, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function loadEnv(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = { ...loadEnv(".env"), ...loadEnv(".env.secrets") };
const baseUrl = (env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "");
const anonKey = env.VITE_SUPABASE_ANON_KEY ?? "";
const cronSecret = env.PUBLISH_CRON_SECRET ?? "";

if (!baseUrl || !cronSecret) {
  console.log("RESULTADO: INCONCLUSIVO — falta VITE_SUPABASE_URL ou PUBLISH_CRON_SECRET no .env/.env.secrets");
  process.exit(0);
}

const results = [];
function record(id, ok, detail) {
  results.push({ id, ok, detail });
  console.log(`${ok ? "OK   " : "FALHA"} ${id}: ${detail}`);
}

/** Corre um ficheiro .sql contra a base remota e devolve a linha final como JSON. */
function queryJson(sqlFile) {
  return supabase(["db", "query", "--linked", "--file", sqlFile, "--output-format", "json"]);
}

/**
 * Lê a observação e desembrulha-a.
 *
 * O `--output-format json` devolve `[{ "observacao": { ... } }]`. Uma primeira
 * versão deste script leu `obs.total_tentativas` em vez de
 * `obs.tentativas.total_tentativas`: todos os números vinham `undefined`, os
 * `Number(x ?? 0)` davam zero, e o relatório dizia FALHA a coisas que tinham
 * passado. Fica registado porque um erro de leitura do resultado é
 * indistinguível de um resultado negativo — e é a forma mais fácil de "provar" o
 * contrário do que aconteceu.
 */
function observar() {
  const raw = queryJson("attic/probe-fase1-observe.sql");
  const parsed = JSON.parse(raw);
  const obs = parsed?.[0]?.observacao;
  if (!obs) throw new Error(`observação ilegível: ${raw.slice(0, 300)}`);
  return {
    total: Number(obs.total_tentativas ?? 0),
    tentativas: obs.tentativas ?? {},
    entradas: obs.entradas ?? {},
    maxPorChave: Number(obs.max_tentativas_por_chave ?? 0),
    exemplo: obs.exemplo ?? null,
  };
}

/**
 * Repõe as entradas do fixture no estado "vencidas e por tentar".
 *
 * Necessário entre provas: cada entrada tem um tecto de 5 tentativas
 * (`publish_attempt_count < 5` no claim) e, com um token falso, esgota-o depressa.
 * Sem esta reposição, a prova seguinte mediria zero porque já não havia nada a
 * reclamar — e não porque a exclusão mútua tivesse funcionado.
 */
function reporEntradas() {
  const sql = [
    "update public.calendar_entries",
    "   set status = 'scheduled',",
    "       publish_claim_id = null,",
    "       publish_claimed_at = null,",
    "       publish_attempt_count = 0,",
    "       publish_error = null,",
    "       published_at = null,",
    "       updated_at = now()",
    ` where workspace_id = '${WS}';`,
    `select count(*) as repostas from public.calendar_entries where workspace_id = '${WS}';`,
  ].join("\n");

  const tmp = join(tmpdir(), `probe-fase1-reset-${Date.now()}.sql`);
  writeFileSync(tmp, sql, "utf8");
  try {
    return supabase(["db", "query", "--linked", "--file", tmp, "--output-format", "json"]);
  } finally {
    unlinkSync(tmp);
  }
}

async function callCron(label, secret = cronSecret) {
  const res = await fetch(`${baseUrl}/functions/v1/publish-scheduled`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ requested_by: label }),
  });
  return { status: res.status, body: await res.text() };
}

/**
 * Cria UMA entrada nova e vencida, depois do fixture, e devolve o id dela.
 *
 * Porque é preciso: o cron corre a cada minuto e o fixture leva alguns segundos a
 * ser criado, portanto as entradas do fixture podem já ter sido processadas antes
 * de o critério A começar a medir. Uma primeira versão desta prova media "apareceram
 * tentativas novas?" e dava FALHA numa execução em que o cron tinha funcionado
 * perfeitamente — só que antes de a medição começar. O resultado era um falso
 * negativo com a assinatura de um problema real, que é a pior coisa que uma prova
 * pode produzir.
 *
 * Com uma entrada criada DEPOIS do baseline, a asserção passa a ser independente
 * do momento: se o cron a processar, é porque o relógio a levou lá.
 */
function armarEntradaNova() {
  const sql = [
    "do $$",
    "declare",
    "  v_item uuid := gen_random_uuid();",
    "  v_entry uuid := gen_random_uuid();",
    "begin",
    "  insert into public.content_items (id, workspace_id, type, status, topic, body, hashtags, keywords_used, source)",
    `  values (v_item, '${WS}', 'post', 'draft', 'Prova Fase 1 — entrada armada', 'Corpo da entrada armada.', '{}', '{}', 'user_written');`,
    "  insert into public.content_gate_results (content_item_id, status, checks, failed_reasons, gate_version)",
    "  values (v_item, 'approved', '{}'::jsonb, '{}', '1.0.0-prova-fase1');",
    "  update public.content_items set status = 'scheduled' where id = v_item;",
    "  insert into public.calendar_entries (id, workspace_id, scheduled_for, week_key, topic, status, content_item_id)",
    `  values (v_entry, '${WS}', now() - interval '1 minute', '2026-09-14', 'Prova Fase 1 — entrada armada', 'scheduled', v_item);`,
    "  perform set_config('probe.entry', v_entry::text, false);",
    "end;",
    "$$;",
    "select current_setting('probe.entry', true) as entry_id;",
  ].join("\n");

  const tmp = join(tmpdir(), `probe-fase1-arm-${Date.now()}.sql`);
  writeFileSync(tmp, sql, "utf8");
  try {
    const raw = supabase(["db", "query", "--linked", "--file", tmp, "--output-format", "json"]);
    return JSON.parse(raw)?.[0]?.entry_id ?? null;
  } finally {
    unlinkSync(tmp);
  }
}

// ------------------------------------------------------------
console.log("=== Setup: fixture ===");
try {
  const saida = queryJson("attic/probe-fase1-fixture.sql");
  console.log(saida.trim());
} catch (e) {
  console.log("falha ao criar o fixture.");
  console.log("stdout:", String(e.stdout ?? "").trim() || "(vazio)");
  console.log("stderr:", String(e.stderr ?? "").trim() || "(vazio)");
  process.exit(1);
}
// Cria/actualiza a função de observação.
queryJson("attic/probe-fase1-observe.sql");
console.log(`fixture pronto no workspace ${WS}`);

// ------------------------------------------------------------
console.log("\n=== 1) Autorização: modelo único, falha fechado ===");
{
  const semCredencial = await fetch(`${baseUrl}/functions/v1/publish-scheduled`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  record("sem credencial → 401", semCredencial.status === 401, `HTTP ${semCredencial.status}`);

  const segredoErrado = await callCron("prova", "segredo-errado-mas-com-tamanho-suficiente-para-passar");
  record("segredo errado → 401", segredoErrado.status === 401, `HTTP ${segredoErrado.status}`);

  // Um JWT de utilizador (a chave anónima é um JWT válido e bem assinado) tem de
  // ser RECUSADO com 403 — não aceite, não ignorado.
  const comJwt = await callCron("prova", anonKey);
  record(
    "JWT de utilizador → 403 (dois modelos de autorização não convivem)",
    comJwt.status === 403,
    `HTTP ${comJwt.status} ${comJwt.body.slice(0, 100)}`,
  );
}

// ------------------------------------------------------------
console.log("\n=== 2) Critérios A e B: o ciclo corre pelo relógio, sem app aberta ===");
{
  // Arma uma entrada NOVA depois de tirar o baseline. Assim o resultado não
  // depende de o cron ter ou não passado antes de a medição começar.
  const entryId = armarEntradaNova();
  if (!entryId) {
    record("A) entrada armada criada", false, "não foi possível criar a entrada armada");
  } else {
    console.log(`entrada armada: ${entryId}`);
  }

  const antes = observar();
  console.log(`baseline: ${antes.total} tentativas, soma attempt_count=${antes.entradas.soma_attempt_count}`);

  // A app desktop não está envolvida em nada disto: quem dispara é o pg_cron, na
  // base de dados. Esperar aqui é esperar pelo RELÓGIO, não por uma chamada.
  let depois = antes;
  let esperou = 0;
  const limite = 150;
  while (esperou < limite) {
    await new Promise((r) => setTimeout(r, 10_000));
    esperou += 10;
    depois = observar();
    if (depois.total > antes.total) {
      console.log(`o cron disparou: ${antes.total} → ${depois.total} tentativas (após ${esperou}s)`);
      break;
    }
  }

  record(
    "A) pg_cron disparou o ciclo com a app fechada",
    depois.total > antes.total,
    `tentativas ${antes.total} → ${depois.total} após ${esperou}s de espera pelo relógio`,
  );

  const t = depois.tentativas;
  record(
    "B) existe tentativa com triggered_by='scheduled' e actor_user_id IS NULL",
    Number(t.com_trigger_scheduled ?? 0) > 0 && Number(t.com_actor_nulo ?? 0) > 0,
    `triggered_by='scheduled': ${t.com_trigger_scheduled} · actor_user_id nulo: ${t.com_actor_nulo}`,
  );
  record(
    "B) a auditoria não deixou tentativas presas em 'claimed'",
    Number(t.claimed_por_fechar ?? 0) === 0,
    `presas em 'claimed': ${t.claimed_por_fechar}`,
  );
  console.log(`exemplo de linha de auditoria: ${JSON.stringify(depois.exemplo)}`);
}

// ------------------------------------------------------------
console.log("\n=== 3) Critério C: seis instâncias do cron em paralelo ===");
{
  reporEntradas();
  const antes = observar();
  const somaAntes = Number(antes.entradas.soma_attempt_count ?? 0);
  const totalAntes = antes.total;
  const entradas = Number(antes.entradas.entradas ?? 0);
  console.log(`antes: ${entradas} entradas · soma attempt_count=${somaAntes} · tentativas=${totalAntes}`);

  // Seis pedidos simultâneos sobre as entradas vencidas. Sem exclusão mútua, cada
  // pedido reclamaria as mesmas entradas e a soma de publish_attempt_count subiria
  // 6× o número de entradas.
  const respostas = await Promise.all(
    Array.from({ length: 6 }, (_, i) => callCron(`prova-concorrencia-${i}`)),
  );
  console.log(`respostas HTTP: ${respostas.map((r) => r.status).join(", ")}`);

  const depois = observar();
  const e = depois.entradas;
  const incremento = Number(e.soma_attempt_count ?? 0) - somaAntes;

  console.log(
    `depois: soma attempt_count=${e.soma_attempt_count} (+${incremento}) · ` +
      `tentativas novas=${depois.total - totalAntes} · máx. por chave=${depois.maxPorChave}`,
  );

  // A asserção mais directa: cada entrada foi reclamada EXACTAMENTE uma vez,
  // apesar de 6 instâncias a competir. Nem 6× entradas, nem zero.
  record(
    "C) cada entrada foi reclamada exactamente uma vez por 6 instâncias concorrentes",
    entradas > 0 && incremento === entradas,
    `${incremento} reclamações para ${entradas} entradas`,
  );
  record(
    "C) nenhuma chave de idempotência tem mais de uma tentativa (sai um post, não dois)",
    depois.maxPorChave === 1,
    `máximo de tentativas para a mesma chave: ${depois.maxPorChave}`,
  );
  record(
    "C) nenhuma entrada ficou com claim preso",
    Number(e.sem_claim ?? 0) === Number(e.entradas ?? 0),
    `entradas sem claim: ${e.sem_claim}/${e.entradas}`,
  );
}

// ------------------------------------------------------------
console.log("\n=== Resumo ===");
const falhas = results.filter((r) => r.ok !== true);
for (const r of results) {
  console.log(`  ${r.ok ? "[OK]   " : "[FALHA]"} ${r.id} — ${r.detail}`);
}
console.log(
  falhas.length === 0
    ? "\nRESULTADO: todos os pontos verificáveis passaram."
    : `\nRESULTADO: ${falhas.length} ponto(s) falharam.`,
);
console.log(
  "\nNÃO PROVADO nesta prova: que o post aparece no perfil. Não há ligação LinkedIn\n" +
    "no projeto remoto, logo o acesso à API falha sempre e o desfecho registado é\n" +
    "`failed`. Provar a publicação real exige um token emitido pelo LinkedIn.\n" +
    "O refresh do token (advisory lock por workspace) também não foi exercitado ao\n" +
    "vivo com um refresh_token real — só o seu caminho de falha, que está provado.",
);
