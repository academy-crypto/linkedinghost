# Governança — Ghost Profile LinkedIn

> Documento vivo (criado na auditoria de segurança de 2026-09-01, achado GOV-01).
> Preencher os campos `DESCONHECIDO` antes do lançamento.

## Inventário da aplicação

| Campo | Valor |
|---|---|
| Nome | Ghost Profile LinkedIn |
| Tipo | Aplicação desktop (Tauri 2.x + React) + backend Supabase cloud |
| Repositório | `ghost-profile-linkedin_v1` · remote `academy-crypto/linkedinghost` |
| **Proprietário / responsável** | **DESCONHECIDO — nomear responsável** |
| Finalidade | Motor de ghostwriting para LinkedIn (auditoria, calendário, geração, CRM) |
| Dados processados | Histórias, rascunhos, contactos (CRM), keywords, perfis, engagement, maturidade |
| Classificação de dados | Pessoais (histórias, contactos com email, perfil) — ver `docs/threat-model.md` |
| Ambientes | dev (local, sem Docker) · cloud Supabase (project ref `grpxjyubijnueirmoinp`) |
| URLs públicas | Nenhuma página pública; app desktop. `site_url` cloud: **confirmar** no dashboard Supabase |
| Dependências críticas | Supabase, LinkedIn API, Groq/OpenAI (LLM), GitHub Actions |
| Data de criação | 2026-08 (Fase 0) |
| Última revisão de segurança | 2026-09-01 (auditoria completa — `security-reports/`) |
| Próxima revisão agendada | **DESCONHECIDO — agendar revisão periódica** |
| Plano de desativação | **DESCONHECIDO — definir antes do lançamento** |
| Contas dos serviços | Confirmar que Supabase/LLM/LinkedIn usam contas **organizacionais** (não pessoais) |

## Processo de segurança

1. **Reporte de vulnerabilidades:** seguir `SECURITY.md` (substituir o email
   placeholder por endereço real).
2. **CI (GitHub Actions):** typecheck, lint, testes unitários, build, E2E,
   migrações+RLS (pgTAP) e scan de segredos (gitleaks). Nenhum push para `main`
   sem revisão (ver regras de versionamento no PLR).
3. **Segredos:** nunca em `.env` commitado, bundles, docs ou logs. Só secrets do
   projeto Supabase / Vault. Rotação imediata de qualquer chave exposta.
4. **Billing:** não implementado (Fase 5 adiada). `subscriptions` é apenas
   placeholder — quando implementado, seguir o fluxo de aprovação de
   integrações com sistemas de pagamento.
5. **Desativação:** quando uma aplicação for descontinuada, registar aqui a
   data, os dados eliminados/exportados e a confirmação de remoção de
   credenciais e domínios.
