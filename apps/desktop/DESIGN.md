# Ghost Profile Desktop — Design System (`DESIGN.md`)

> Especificação canónica partilhada na raiz documental: [docs/DESIGN.md](../../docs/DESIGN.md).

Este ficheiro ancora o contrato visual **Editorial Instrument** diretamente na raiz do pacote `@ghost/desktop`:

- **Operate (app autenticada — `src/styles.css`)**:
  - Superfícies Light Editorial (`#F9F8F6` / `#FFFFFF` / `#F3F1EC`) e Dark Studio (`.dark`: `#111110` / `#191917` / `#201F1D`) com `--shadow-rgb` adaptado para elevação escura.
  - Acento editorial `#1E3A5F` (`#60A5FA` em Dark Studio), semântico de aviso `#8A5A00` (AA), sucesso `#1F6F4A`, erro `#B42318`.
  - Tipografia: `Source Serif 4` (títulos), `Hanken Grotesk` (UI operacional), `JetBrains Mono` com `tabular-nums` (contadores, datas, quotas, SLA).
- **Persuade (landing pública — `src/landing.css`, isolada sob `.landing`)**:
  - Paleta terracota `#FAF9F5` / `#EFE9DE` / `#A5543A`, muted `#5F5D57` (AA sobre `#FAF9F5` e `#EFE9DE`), corpo `Schibsted Grotesk`.
- **Acessibilidade e Movimento**:
  - `prefers-reduced-motion: reduce` anula animações e transformações contínuas mantendo apenas feedback curto (`120ms`) de `opacity` e `color`.
  - `:focus-visible` e roving `tabindex` em listas de separadores (`handleTabListKeyDown`), e rolagem via `safeScrollIntoView`.
