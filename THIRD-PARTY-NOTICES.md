# Third-Party Notices

O **Ghost Profile** é software comercial proprietário que incorpora, adapta ou deriva componentes seletivos do projeto **CogSend** (`https://github.com/cogsend/cogsend`), distribuído sob a licença MIT.

---

## CogSend — Licença MIT

```text
MIT License

Copyright (c) 2026 DeepakNess

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Notas sobre dependências de terceiros herdadas do CogSend

O ficheiro `THIRD-PARTY-NOTICES.md` original do CogSend distingue dois conjuntos de pacotes de terceiros:

1. **Dependências incluídas no runtime original do CogSend (Worker):**
   - `@lucide/svelte` 1.45.0 — ISC — `https://github.com/lucide-icons/lucide`
   - `@modelcontextprotocol/core` 2.0.0 — MIT — `https://github.com/modelcontextprotocol/typescript-sdk`
   - `@modelcontextprotocol/server` 2.0.0 — MIT — `https://github.com/modelcontextprotocol/typescript-sdk`
   - `@sveltejs/kit` 2.70.3 — MIT — `https://github.com/sveltejs/kit`
   - `clsx` 2.1.1 — MIT — `https://github.com/lukeed/clsx`
   - `cookie` 0.6.0 — MIT — `https://github.com/jshttp/cookie`
   - `date-fns` 4.4.0 — MIT — `https://github.com/date-fns/date-fns`
   - `devalue` 5.9.4 — MIT — `https://github.com/sveltejs/devalue`
   - `drizzle-orm` 0.45.2 — Apache-2.0 — `https://github.com/drizzle-team/drizzle-orm`
   - `esm-env` 1.2.2 — MIT — `https://github.com/benmccann/esm-env`
   - `set-cookie-parser` 3.1.2 — MIT — `https://github.com/nfriedly/set-cookie-parser`
   - `svelte` 5.57.0 — MIT — `https://github.com/sveltejs/svelte`
   - `uqr` 0.1.3 — MIT — `https://github.com/unjs/uqr`
   - `zod` 4.6.2 — MIT — `https://github.com/colinhacks/zod`

2. **Ferramentas de build e teste do repositório CogSend (não distribuídas em produção):**
   - Pacotes de tooling sob licenças permissivas (MIT, Apache-2.0, MIT OR Apache-2.0), incluindo `@eslint/js`, `@libsql/client`, `@modelcontextprotocol/client`, `@playwright/test`, `@sveltejs/adapter-cloudflare`, `@sveltejs/vite-plugin-svelte`, `@tailwindcss/vite`, `@types/node`, `eslint`, `prettier`, `svelte-check`, `tailwindcss`, `typescript`, `typescript-eslint`, `vite`, `vitest` e `wrangler`.

### Aplicação no Ghost Profile

- Conforme a [ADR-002](docs/adr/0002-fusao-cogsend-motor-publicacao.md), o Ghost Profile **não** adota o stack SvelteKit nem `drizzle-orm`/D1 do CogSend; apenas os módulos de publicação, media/vídeo, conector Zernio, utilitários de domínio, API/MCP (que utilizam licenças permissivas como MIT/Apache-2.0, ex. `@modelcontextprotocol/server`, `@modelcontextprotocol/core`, `zod`) e convenções CSS de acessibilidade são absorvidos para o monorepo React/TypeScript/Supabase.
- Todos os pacotes listados no aviso original do CogSend possuem licenças permissivas (MIT, Apache-2.0, ISC ou MIT OR Apache-2.0). Na árvore de build original do CogSend existiam dependências transitivas de build-only com copyleft fraco (`lightningcss` MPL-2.0 via Tailwind/Vite e `sharp`/libvips LGPL-3.0-or-later via runtime local do `wrangler`), que não integram artefactos de produção distribuídos.
- O texto canónico da licença de qualquer dependência npm efetivamente incluída no Ghost Profile corresponde ao ficheiro `LICENSE` publicado no respetivo pacote em `node_modules/<package>/LICENSE`. Sempre que novas dependências do motor absorvido (por exemplo SDK MCP ou utilitários Cloudflare) sejam adicionadas aos `package.json` do Ghost Profile, esta lista deve ser revista e atualizada.
