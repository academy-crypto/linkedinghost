# SECURITY.md

Como reportar vulnerabilidades e as garantias de segurança do
**Ghost Profile LinkedIn**.

## Reportar uma vulnerabilidade

Envie um e-mail para **security@ghost-profile.example.com** (substituir pelo
endereço real antes do lançamento). Não crie issues públicas para
vulnerabilidades de segurança.

Inclua:
- descrição do problema;
- passos para reproduzir;
- impacto estimado;
- versão/commit afetado, se conhecido.

Responderemos com um plano de correção e um cronograma.

## Garantias de segurança (Fase 0)

- **Isolamento entre contas:** RLS ativa em todas as tabelas com `workspace_id`,
  validate por teste positivo e negativo (pgTAP).
- **Gate de validação:** nenhum `ContentItem` pode ser marcado como `ready`
  sem um `ContentGateResult` aprovado — garantido por trigger na base de dados
  e por schema no domínio.
- **IA segura:** nenhum endpoint de IA entra em produção sem autenticação e
  quota; chaves de IA só server-side com rotação.
- **Idempotência persistida:** as guardas de idempotência vivem em base de
  dados, nunca só em memória.
- **Sem scraping:** o acesso ao LinkedIn usa apenas API autorizada (ADR-004).
- **Cifra em repouso:** o cache local SQLite (histórias, rascunhos) será
  cifrado na Fase 1.

## Política de divulgação responsável

Damos os devidos créditos a quem reportar de forma responsável, salvo se
solicitado o anonimato. Reservamo-nos o direito de rejeitar relatos de
automated scanners inofensivos.
