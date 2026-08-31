# Authentication Audit — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01
**Método:** leitura de código (authService, LoginPage, edge functions, config.toml).

## 1. How authentication works

**Cloud mode** (default — `.env` has `VITE_SUPABASE_URL`):
- `createClient(url, anonKey).auth.signInWithPassword(email, password)`.
- Returns `SessionUser { id, email, accessToken }` —  token stored **only in memory** (Zustand).
- `supabase-js` persists session to localStorage internally (standard Supabase SDK behavior).
- `signOut()` calls `client.auth.signOut()` when cloud configured; clears local state.
- `signUp()` creates account via Supabase Auth; handles "already_registered" → auto-login.

**Demo mode** (no `VITE_SUPABASE_URL`):
- Any non-empty email+password → local session with fixed `DEMO_USER_ID = "00000000-0000-4000-8000-000000000001"`.
- No server validation at all.
- UI shows "(RF-01)" and demo note.

## 2. Findings

### AA-01 · BAIXO — Email confirmation disabled (enable_confirmations = false)

- **Estado:** Reproduzida com segurança (config.toml).
- **Criticidade:** Baixa.
- **Arquivo:** `supabase/config.toml` linha 225: `enable_confirmations = false`.
- **Descrição:** Novo utilizador pode logar sem confirmar email. Isto é
  aceitável para uma app desktop (Tauri) onde o email é uma identificação mas
  não uma porta de entrada para dados sensíveis inter-utilizadores (o RLS isola
  por workspace). Contudo, é uma redução de segurança em relação ao padrão.
- **Impacto:** Privacidade (um email errado não é detectado). Baixo.
- **Correção recomendada:** `enable_confirmations = true` no `config.toml` (local
  dev) e no dashboard do Supabase cloud.
- **Risco residual:** Aceite (app desktop, sem dados partilhados).

### AA-02 · MÉDIA — Demo mode auto-login without validation

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Média.
- **Arquivos:** `apps/desktop/src/lib/authService.ts` (linhas 41-46, 66-75),
  `LoginPage.tsx` (linhas 85-94).
- **Descrição:** Quando `VITE_SUPABASE_URL` não está definido (ou a variável de
  ambiente não está acessível), **qualquer email+password não vazios** faz login
  local com um `DEMO_USER_ID` fixo. O `signUp()` também cai para erro "Sem
  Supabase configurado". O modo demo é uma conveniência de desenvolvimento e
  E2E (Playwright), mas **não há uma variável de ambiente explícita para o
  ativar** — ele ativa-se por ausência de config.
- **Risco:** Se um build de produção for distribuído **sem os VITE_* env vars**
  (ou se elas não forem injetadas corretamente no bundle), a app arranca em
  modo demo — qualquer pessoa com acesso à app local pode criar uma sessão
  (dados locais, sem cloud — mas a app mostra-se funcional). O utilizador real
  pode não perceber que está em demo.
- **Mitigação atual:** O `.env` na raiz tem `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`,
  que são inlineadas pelo Vite no bundle. Logo, o build de produção com este
  `.env` terá cloud mode ativo — o risco é apenas se o `.env` faltar ou se as
  vars não forem expostas no processo de build.
- **Correção recomendada:** Exigir `VITE_DEMO_MODE = "true"` OU `VITE_SUPABASE_URL`
  para ativar login; se nenhum estiver presente, `signIn`/`signUp` devem
  devolver erro "modo não configurado". A demo mode nunca deve ser o fallback
  silencioso.
- **Risco residual:** Baixo (enquanto o `.env` existir no build). Aceite com
  nota de correção recomendada.

### AA-03 · INFORMATIVA — Auto-login on "already_registered" (signUp)

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Informativa.
- **Arquivo:** `apps/desktop/src/LoginPage.tsx` linhas 35-38.
- **Descrição:** Se `signUp(email, password)` retorna `"already_registered"`,
  a UI faz `signIn(email, password)` automaticamente. Isto é aceitável porque
  o utilizador estava a tentar criar a conta e ambas as ações usam a mesma
  password (a UI não guarda password). Não há vetor de enumeração porque a
  mensagem de erro já indica "already_registered" — mas a distinção entre
  "conta existe" e "erro de servidor" pode ser usada para enumeração.
- **Impacto:** Enumeração de contas possível (saber se um email está registado).
  Baixo — o Supabase Auth já indica "already registered" por omissão.
- **Correção:** Não bloquear o registo único; usar mensagem genérica como
  "proceed to login" (já é o que acontece). Manter.
- **Risco residual:** Aceite.

### AA-04 · MÉDIA — Password policy weak (min 6 chars, no requirements)

- **Estado:** Reproduzida com segurança (config.toml).
- **Criticidade:** Média.
- **Arquivo:** `supabase/config.toml` linhas 181-184: `minimum_password_length = 6`,
  `password_requirements = ""`.
- **Descrição:** A password mínima é 6 caracteres, sem exigência de maiúsculas,
  números ou símbolos. Isto é fraco para um sistema que guarda dados pessoais
  (histórias, contactos, engajamento).
- **Impacto:** Ataque de força bruta ou dicionário contra contas. Médio.
- **Correção recomendada:** `minimum_password_length = 8`, `password_requirements = "lower_upper_letters_digits"`.
  No `config.toml` (local) e no dashboard do Supabase cloud. O código da app
  não precisa de mudar (a validação é feita pelo Supabase Auth).
- **Risco residual:** Enquanto não alterado, fraco.

### AA-05 · INFORMATIVA — No MFA, no OTP, no SSO

- **Estado:** Reproduzida com segurança (config.toml).
- **Criticidade:** Informativa.
- **Relevância:** Para uma app desktop de ghostwriting, MFA seria desejável mas
  não obrigatório. O Supabase suporta MFA TOTP/Phone/WebAuthn mas está
  desativado no config. Aceitável para o momento.
- **Correção recomendada:** Considerar TOTP MFA quando o produto tiver dados
  reais de produção.

### AA-06 · INFORMATIVA — JWT expiry 3600s, refresh token rotation enabled

- **Estado:** Reproduzida com segurança (config.toml).
- **Criticidade:** Informativa (boa prática).
- **Arquivo:** `supabase/config.toml` linhas 164-173.
- **Descrição:** `jwt_expiry = 3600` (1 hora — padrão seguro), `enable_refresh_token_rotation = true`
  (rota cada refresh), `refresh_token_reuse_interval = 10` (10s de tolerância
  para race conditions). Configuração adequada.

### AA-07 · NÃO-ACHADO — Sem rota de recuperação de password

- **Estado:** Não reproduzido (não implementado).
- **Descrição:** A UI não tem "Esqueci-me da password". O Supabase Auth suporta
  `resetPasswordForEmail()` mas a app não o chama. Isto é aceitável para uma
  app desktop onde o utilizador cria a conta e a password é gerida pelo
  navegador/gestor de passwords.
- **Correção:** Adicionar fluxo de recuperação quando necessário.

### AA-08 · NÃO-ACHADO — Rotas edge functions exigem autenticação

- **Estado:** Reproduzida com segurança (código da edge function).
- **Arquivo:** `supabase/functions/ai-gateway/index.ts` linhas 42-51.
- **Descrição:** `ai-gateway` verifica Bearer JWT (401) e workspace membership (403)
  antes de qualquer processamento. `linkedin-oauth-callback` não tem sessão
  (é callback OAuth) — validado via `state` persistido.
- **Veredito:** OK.

### AA-09 · NÃO-ACHADO — Logout invalida sessão cloud

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `apps/desktop/src/lib/authService.ts` linha 99: `client.auth.signOut()`.
- **Descrição:** Quando cloud mode, `signOut` chama o Supabase Auth `signOut()`
  que invalida o refresh token. A sessão local (Zustand) é limpa.
- **Veredito:** OK.

## 3. Summary

| ID | Severidade | Título | Estado |
|---|---|---|---|
| AA-01 | Baixa | Email confirmation disabled | Reproduzida |
| AA-02 | Média | Demo mode auto-login sem validação | Reproduzida |
| AA-03 | Informativa | Auto-login on "already_registered" | Reproduzida |
| AA-04 | Média | Password policy weak (min 6) | Reproduzida |
| AA-05 | Informativa | No MFA/OTP/SSO | Reproduzida |
| AA-06 | Informativa | JWT expiry 3600s + rotation OK | Não-achado |
| AA-07 | — | Sem recuperação de password | Não reprod. |
| AA-08 | — | Edge functions exigem auth | OK |
| AA-09 | — | Logout invalida sessão | OK |

**Conclusão:** A autenticação base (Supabase Auth) é sólida. Os pontos fracos
são (a) `enable_confirmations = false`, (b) password mínima 6, (c) demo mode
silencioso. Nenhum achado crítico.

## 4. Correções a implementar

1. **AA-02:** `authService.ts` — exigir `VITE_DEMO_MODE = "true"` explícito para
   ativar demo; sem config e sem demo, devolver erro.
2. **AA-04:** `supabase/config.toml` — `minimum_password_length = 8`,
   `password_requirements = "lower_upper_letters_digits"`.
3. **AA-01:** `supabase/config.toml` — `enable_confirmations = true`.