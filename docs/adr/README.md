# Architectural Decision Records (ADRs)

Registo de Decisões de Arquitetura do Ghost Profile LinkedIn.

| Número | Título | Data | Estado | Decisão / Contexto |
|---|---|---|---|---|
| [ADR-0001](./0001-persistencia-cloud-first.md) | Persistência é cloud-first; `local-store` arquivado | 2026-09-12 | Aceite | Decide WP-06: Postgres/Supabase é a única fonte de verdade; `MemoryStore` volátil com outbox; `packages/local-store` movido para `attic/local-store`. |

---

## Nota sobre Citações Históricas a `ADR-004`

Em documentos anteriores (ex.: `docs/SECURITY.md`, `docs/threat-model.md`, `docs/supabase-setup.md` e `docs/ghost-profile-linkedin-plr-agent-loop-v2.md`), existem 19 citações a **"ADR-004"** ou **"ADR-004 do PLR v1.0"**.
* **Origem:** Esta referência provém do texto original de governança e threat model do PLR v1.0, consagrando o princípio de **fronteira server-side para chaves e segredos de IA/LinkedIn** (nenhum segredo vive no bundle cliente; leitura restrita ao Vault / Deno.env nas Edge Functions — regra SEC-02).
* **Harmonização:** As ADRs formais deste repositório foram iniciadas com a numeração canónica `0001`. A referência a `ADR-004` permanece válida documentalmente como o identificador histórico da regra de segregação de segredos server-side.
