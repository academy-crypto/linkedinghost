# Governança — Ghost Profile LinkedIn

> Documento vivo (criado na auditoria de segurança de 2026-09-01, achado GOV-01).
> Preencher os campos `DESCONHECIDO` antes do lançamento.

## Inventário da aplicação

| Campo | Valor |
|---|---|
| Nome | Ghost Profile LinkedIn |
| Tipo | ⚠ SPA web (React + Vite) empacotável como desktop (Tauri 2.x) + backend Supabase cloud. Hoje o renderer **não** usa APIs Tauri (0 importações de `@tauri-apps/api`) — ver `docs/auditoria-2026-09-10-relatorio.md`, eixo Front-end |
| Repositório | `ghost-profile-linkedin_v1` · remote `academy-crypto/linkedinghost` |
| **Proprietário / responsável** | **DESCONHECIDO — nomear responsável** (bloqueante: sem dono, ninguém pode executar a rotação de credenciais abaixo) |
| Finalidade | Motor de ghostwriting para LinkedIn (auditoria, calendário, geração, CRM) |
| Dados processados | Histórias, rascunhos, contactos (CRM), keywords, perfis, engagement, maturidade |
| Classificação de dados | Pessoais (histórias, contactos com email, perfil) — ver `docs/threat-model.md` |
| Ambientes | dev local (Vite, sem Docker) · cloud Supabase (project ref `grpxjyubijnueirmoinp`) · **web Vercel: preview por PR + produção** (desde `17b7275`; PR #1 fundido em `2c197bd`) |
| URLs públicas | ⚠ **Esta linha dizia "nenhuma página pública; app desktop" — já não é verdade.** A SPA é servida publicamente nos domínios Vercel (`*.vercel.app`), portanto o bundle e o código de cliente são acessíveis a qualquer pessoa; a superfície exposta é Auth + PostgREST com RLS + as 4 Edge Functions. Confirmar no painel Supabase os `redirect URLs`/`site_url` para esses domínios (`supabase/config.toml:158` só tem `http://127.0.0.1:3080`). Ver `docs/deploy.md`. |
| Dependências críticas | Supabase, LinkedIn API, Groq/OpenAI (LLM), Resend (email), GitHub Actions, Vercel |
| Data de criação | 2026-08 (Fase 0) |
| Última revisão de segurança | **2026-09-10** — auditoria de 5 especialidades (`docs/auditoria-2026-09-10-relatorio.md` + `-recomendacoes.md`). Anterior: 2026-09-01 (`security-reports/`). |
| **Ações obrigatórias e por fazer** | (1) **Rodar/revogar a credencial de teste** exposta no histórico publicado (`SEC-01`) e em claro na documentação até 2026-09-10 (`SEC-04`) — §3 exige rotação imediata, logo este item está **vencido**; (2) **purge de histórico: decidido NÃO fazer (2026-09-10)** — o único valor em `ceb2f92`/`4406966`/`e5397c1` é uma palavra-passe de **conta de teste** (`authenticated`, limitado por RLS ao seu workspace) e já foi **revogada**; varrimento dos 106 commits não encontrou `service_role`, password de BD nem chave de provedor com formato de valor real. Um `git filter-repo` reescreveria todos os SHA e parte o registo de governança (dezenas de commits citados nesta doc e em `security-reports/`). Racional completo em `issue-tracker.md` §D-04; (3) não validar o deploy das Edge Functions sem fechar `LINK-01` e `SEC-05`; (4) proteger as colunas de quota de escrita pelo cliente (`QUOTA-01`); (5) **não** versionar `relatorio de problema.md` antes de rodar a credencial e redigir a linha 13 (`SEC-04`/`HYG-01`). |
| Próxima revisão agendada | **DESCONHECIDO — agendar revisão periódica** (sugestão desta auditoria: repetir depois de fechar os Críticos `SYNC-03`, `QUOTA-01`, `LINK-01` e a rotação do `SEC-01`/`SEC-04`) |
| Plano de desativação | **DESCONHECIDO — definir antes do lançamento** (atenção: para este efeito o lançamento já aconteceu — existe URL público) |
| Contas dos serviços | Confirmar que Supabase/LLM/LinkedIn/Resend/**Vercel** usam contas **organizacionais** (não pessoais). Nota lida a 2026-09-10: existe `.env.local` no directório de trabalho com um `VERCEL_OIDC_TOKEN` (gerado pela CLI Vercel). Está ignorado pelo git e **não** foi commitado, mas é um token de serviço vivo em disco — não partilhar o directório, e não usar `.env.local` como cofre de produção. |

## Processo de segurança

1. **Reporte de vulnerabilidades:** seguir `SECURITY.md` (substituir o email
   placeholder por endereço real).
2. **CI (GitHub Actions):** typecheck, lint, testes unitários, build, E2E,
   migrações+RLS (pgTAP) e scan de segredos (gitleaks). Nenhum push para `main`
   sem revisão (ver regras de versionamento no PLR).
   ⚠ Alcance real do job E2E (verificado 2026-09-10): `playwright.config.ts:30-36`
   força `VITE_DEMO_MODE=true`, logo o "E2E verde" não exercita Auth, PostgREST nem o
   `SyncEngine` contra a cloud — ver `E2E-02`. O único portão que toca Postgres real é
   `db-tests` (pgTAP).
3. **Segredos:** nunca em `.env` commitado, bundles, docs ou logs. Só secrets do
   projeto Supabase / Vault. Rotação imediata de qualquer chave exposta.
4. **Billing:** não implementado (Fase 5 adiada). `subscriptions` é apenas
   placeholder — quando implementado, seguir o fluxo de aprovação de
   integrações com sistemas de pagamento.
5. **Desativação:** quando uma aplicação for descontinuada, registar aqui a
   data, os dados eliminados/exportados e a confirmação de remoção de
   credenciais e domínios.
