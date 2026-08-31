# Governance & Shadow Builders — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01

## 1. Inventário da aplicação

| Campo | Valor |
|---|---|
| Nome | Ghost Profile LinkedIn |
| Repositório | `C:\Users\malj\App\ghost-profile-linkedin_v1` |
| Remoto git | `https://github.com/academy-crypto/linkedinghost.git` (origin) |
| Tipo | Desktop Tauri 2.x + React + Supabase cloud |
| Proprietário | (não documentado no repo — DESCONHECIDO) |
| Finalidade | Motor de ghostwriting para LinkedIn |
| Dados processados | Histórias, rascunhos, keywords, contactos CRM, perfis, engagement, maturidade |
| Ambientes | dev (local, sem Docker) · cloud Supabase (project ref `grpxjyubijnueirmoinp`) |
| URLs públicas | nenhuma página web pública; app desktop. `site_url` no config.toml é `http://127.0.0.1:3080` (dev local) |
| Dependências | Supabase, LinkedIn API, Groq/OpenAI (LLM), Tauri, React |
| Utilizadores | contas Supabase Auth (email/password) |
| Último commit | `15282ea` (2026-08-30) |
| Última revisão de segurança | esta auditoria (2026-09-01) — primeira |
| Status | Em desenvolvimento (Fase 6 concluída, sem billing) |
| Classificação de dados | pessoais (stories, contactos, perfil) — ver threat-model |
| Plano de desativação | não documentado — DESCONHECIDO |

## 2. Achados

### GOV-01 · MÉDIA — Sem inventário formal nem proprietário documentado

- **Estado:** Reproduzida com segurança.
- **Criticidade:** Média.
- **Descrição:** não existe um inventário de aplicações (quem é o owner, data de
  criação, classificação de dados, data de revisão de segurança, plano de
  desativação). O `README.md`/`docs` descrevem a arquitetura mas não o
  proprietário nem o processo de revisão.
- **Correção recomendada:** criar `docs/governance.md` com a ficha da
  aplicação (tabela acima) e nomear um responsável.
- **Risco residual:** Médio (sem owner, decisões de segurança não têm dono).

### GOV-02 · BAIXA — URL `site_url` do Supabase aponta para `127.0.0.1:3080` (dev)

- **Estado:** Reproduzida com segurança (config.toml linhas 158-162).
- **Criticidade:** Baixa.
- **Descrição:** `supabase/config.toml` define `site_url = "http://127.0.0.1:3080"`
  e `additional_redirect_urls = ["http://127.0.0.1:3080", "http://localhost:3080"]`.
  Para uma app desktop não há domínio público, o que é coerente. O `.env`
  aponta para o projeto cloud (`grpxjyubijnueirmoinp`), pelo que o `site_url`
  do projeto cloud (configurado no dashboard) pode diferir do config.toml
  local. **Ação:** confirmar o `site_url` real no dashboard do Supabase cloud.
- **Risco residual:** Baixo.

### GOV-03 · INFORMAÇÃO — Conta pessoal vs corporativa

- **Estado:** Desconhecido.
- **Descrição:** o remote git está sob `academy-crypto` (possivelmente uma conta
  organizacional). Não é possível confirmar se a conta Supabase/LLM/LinkedIn é
  pessoal ou corporativa. **Ação:** confirmar que os serviços usam contas
  organizacionais e não contas pessoais.
- **Risco residual:** Desconhecido.

### GOV-04 · BAIXA — Sem monitorização/observabilidade de segurança

- **Estado:** Reproduzida com segurança.
- **Descrição:** não há dashboards de monitorização, alertas de segurança, nem
  review periódica agendada. O CI corre testes mas não há job de segurança.
- **Correção recomendada:** adicionar CI com scan de segredos (gitleaks),
  dependências (npm audit / pnpm audit) e agendar revisões de segurança.
- **Risco residual:** Baixo (app sem produção ativa ainda).

### GOV-05 · INFORMAÇÃO — Shadow builders / apps desconhecidas

- **Estado:** Não reproduzido.
- **Descrição:** o workspace contém apenas esta app; `SKILL_REFERENCE/` tem
  ficheiros de referência (skills/ghostwriter), não aplicações. Sem shadow
  builders identificados.
- **Risco residual:** Nenhum identificado.

### GOV-06 · INFORMAÇÃO — Integrações com CRM/ERP/BI

- **Estado:** Não reproduzido.
- **Descrição:** a "CRM" interna é a tabela `contacts` (parte desta app), sem
  integração com sistemas externos de CRM/ERP/BI. Nenhuma ligação a dados de
  clientes de terceiros.
- **Risco residual:** Nenhum.

## 3. Documentos de governança existentes

- `SECURITY.md` — política de divulgação responsável (email placeholder
  `security@ghost-profile.example.com` — precisa ser substituído por endereço
  real antes do lançamento).
- `docs/threat-model.md` — modelo de ameaças por fase (documento vivo).
- `docs/progress-log.md` — log de progresso.
- **Falta:** inventário formal de aplicações e plano de desativação.

## 4. Summary

| ID | Severidade | Título | Estado |
|---|---|---|---|
| GOV-01 | Média | Sem inventário/proprietário formal | A corrigir |
| GOV-02 | Baixa | site_url dev (confirmar no cloud) | A verificar |
| GOV-03 | Desconhecido | Conta pessoal vs corporativa | Desconhecido |
| GOV-04 | Baixa | Sem monitorização de segurança | A corrigir |
| GOV-05 | — | Shadow builders | Não reprod. |
| GOV-06 | — | Integrações CRM/ERP/BI externas | Não reprod. |

**Conclusão:** sem shadow builders nem integrações não autorizadas a dados de
terceiros. Falta governança formal (inventário + proprietário + revisão
periódica) — achado GOV-01 (média) a corrigir com documentação.