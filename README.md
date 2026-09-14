# Ghost Profile LinkedIn

> Plataforma inteligente de autoridade executiva e motor de ghostwriting estratégico para o LinkedIn.

O **Ghost Profile LinkedIn** é uma aplicação desktop (Tauri 2.x) e web (React 18 + Vite) que analisa o perfil profissional do utilizador, compreende as suas metas de posicionamento e constrói presença e relevância no LinkedIn de forma consistente e autêntica — com auditoria de perfil, calendário editorial, geração estruturada de publicações com gate de qualidade, banco de histórias e CRM de networking executivo.

---

## 📌 Documentação Completa

A documentação detalhada e exaustiva sobre todas as capacidades, arquitetura técnica e estado de desenvolvimento está disponível em:

👉 **[`docs/README.md`](./docs/README.md)** — *Guia completo da plataforma, módulos e provas de runtime.*

### Outros Documentos Canónicos
- [`PRD v2.0`](./docs/ghost-profile-linkedin-prd-v2.md) — Requisitos de produto, personas e visão de negócio.
- [`PLR v2.0`](./docs/ghost-profile-linkedin-plr-agent-loop-v2.md) — Roadmap técnico e invariantes de segurança.
- [`HANDOFF.md`](./HANDOFF.md) — Estado operacional imediato e provas de runtime dos serviços externos.
- [`docs/governance.md`](./docs/governance.md) — Regras de engenharia, fronteira server-side e convenções.
- [`docs/threat-model.md`](./docs/threat-model.md) — Modelo de ameaças e matriz de segurança.
- [`docs/adr/0001-persistencia-cloud-first.md`](./docs/adr/0001-persistencia-cloud-first.md) — Decisão de arquitetura: persistência Cloud-First.

---

## 🛠 Stack Tecnológica

- **Desktop:** Tauri 2.x (Rust) + React 18 / TypeScript + Vite
- **UI & Estilização:** Tailwind CSS + shadcn/ui + Lucide Icons
- **Editor de Conteúdo:** TipTap com preview fiel ao feed do LinkedIn
- **Roteamento & Estado:** TanStack Router + TanStack Query + Zustand
- **Backend & Cloud:** Supabase (PostgreSQL 15+, Auth RLS, Storage, Vault, Edge Functions Deno)
- **Persistência:** Cloud-first (Supabase Postgres) com outbox em memória e sync assíncrono ([ADR-0001](./docs/adr/0001-persistencia-cloud-first.md))
- **IA & Notificações:** Groq LLM com ai-gateway server-side; Brevo v3 primário + Resend fallback automático
- **Testes & CI:** Vitest (435 testes verdes) + Playwright + GitHub Actions

---

## 📊 Estado de Desenvolvimento

| Fase | O quê | Estado |
|:---:|---|:---:|
| **0** | Fundação: monorepo, CI, threat model, migrações | ✅ Concluída |
| **1** | MVP local-first: onboarding, auditoria, geração, calendário, histórias | ✅ Concluída |
| **2** | Conta e cloud: Supabase Auth, RLS estrito, sync | ✅ Concluída |
| **3** | IA segura: ai-gateway, quotas em BD, prompts versionados | ✅ Concluída |
| **4** | Integrações: LinkedIn API oficial (OAuth 2.0 e Vault) | ✅ Concluída |
| **5** | Modo concierge e créditos de faturação | ✅ Concluída |
| **6** | Qualidade: resolução integral dos achados F1–F12 (Wayfinder WP-01 a WP-09) | ✅ Concluída |
| **7** | **Escala Ghost:** ProgressPage, SSI, coaching IA diário, CRM de prioridades | 🚀 **Ativa (v0.3)** |

---

## 🚀 Como Começar

```bash
# Instalar dependências
pnpm install

# Desenvolvimento web-only
pnpm run dev:web

# Desenvolvimento desktop (requer Rust toolchain)
pnpm run dev:desktop

# Verificar tipos TypeScript estritos
pnpm run typecheck

# Rodar a suíte completa de testes (435 testes)
pnpm run test

# Lint e formatação
pnpm run lint
pnpm run format
```

---

## 📄 Licença

Privado — todos os direitos reservados.