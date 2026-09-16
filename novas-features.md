# Ghost Profile — Novas Features

Registo da conversa sobre a evolução do produto, de sistema pensado pra um nicho (segurança corporativa) para plataforma de visibilidade no LinkedIn pra qualquer perfil profissional.

---

## 1. Princípio central: motor universal + camada de dados por utilizador

O erro a evitar é dar aos utilizadores o sistema de orquestração (Sindicato de Carreira) tal como existe hoje. Ele foi escrito à mão pra um perfil só. Reescrever uma skill.md por cliente novo não escala e exige alguém que mexe com prompts.

A solução é separar o que já existe em duas camadas:

**Motor (fixo, serve qualquer perfil):**
- Estrutura de hook, corpo, CTA
- Pesos algorítmicos do LinkedIn (salvamento, comentário longo, dwell time, janela de resposta em 90 min)
- Sistema de tiers de rede (Tier 1 elite, Tier 2 nicho, Tier 3 suporte)
- Framework de auditoria de perfil em 6 camadas
- Protocolo de Parasitagem Ética (comentário consistente antes do pedido de conexão)
- Motor 1→7 (uma história vira sete formatos)

**Dados (variável, um registo por utilizador):**
- Nicho / Topic DNA — capturado no Onboarding, não hardcoded
- Tom de voz e frases banidas
- Banco de evidências e métricas próprias
- Público alvo prioritário
- Nível de carreira (reaproveitar o esqueleto P1 a P5 já desenhado) cruzado com o nicho como eixo livre

O ai-gateway injeta os dados do utilizador no prompt do motor em tempo de execução. O motor é mantido uma vez só; a melhoria chega a todos os utilizadores ao mesmo tempo.

---

## 2. Onboarding como substituto da skill.md

Em vez de escrever uma skill nova por cliente, o Onboarding vira formulário guiado que captura a camada de dados: nicho de atuação, público que quer alcançar, frases e enquadramentos que nunca quer usar, resultados reais que pode citar, nível de carreira (P1–P5).

Isso vira registo estruturado ligado ao workspace da pessoa, não texto solto.

---

## 3. CRM — de agenda de contactos a pipeline de relacionamento

Estado atual: campos simples (Nome, Empresa, Função, Tags, Prioridade).

Evolução: adicionar tier (1/2/3) e fase dentro do protocolo de Parasitagem Ética — comentário inicial, comentário consistente (4–6 semanas), pedido de conexão, DM de valor (janela 48h). Alerta automático quando uma relação ativa passa 7 dias sem interação.

---

## 4. Analytics — de dashboard mocado a motor real

Estado atual: dados mocados (tokens IA, engajamento, auditoria de perfil, rascunho).

Evolução: ingestão real de ficheiros/analytics do LinkedIn, histórico de SSI por utilizador (não só o valor do dia), diagnóstico baseado nos pesos reais do algoritmo (ratio salvamentos/impressões, ratio comentários/impressões, resposta dentro de 90 min), alertas automáticos (cadência baixa, janela de 90 min ignorada, SSI estagnado).

---

## 5. Banco de histórias + Calendário editorial — conectar via Motor 1→7

Estado atual: dois módulos aparentemente independentes.

Evolução: utilizador regista uma experiência no Banco de histórias, sistema oferece os 7 formatos possíveis (post narrativo, post de dados, carrossel, artigo, comentário Tier 1, newsletter, post de mentoria), utilizador escolhe quais quer e isso alimenta o Calendário editorial diretamente.

---

## 6. Fluxo de geração em tempo real — Comentar e Criar Post

Este é o núcleo da experiência do produto.

**Comentar:**
Utilizador cola o post alheio na sessão. O agente cruza a regra universal de comentário estratégico (entrar no meio, sem "excelente post", 15–40 palavras, referenciar detalhe concreto) com o perfil do utilizador (nicho, ângulo, tom), e devolve **2 opções** com ângulos realmente diferentes — não duas variações da mesma frase. Ex: uma reforça o ponto do post com dado/experiência própria, a outra questiona ou complementa com uma perspetiva que o post não cobriu.

**Criar Post:**
Utilizador descreve uma situação, história ou número. O agente cruza com o Topic DNA do utilizador e devolve 2 versões com famílias de hook diferentes (ex: número + tensão vs. situação-limite), seguindo a estrutura já validada de corpo em parágrafos curtos e CTA amarrado à história.

**Aprendizagem de preferência:**
Registar qual opção o utilizador escolhe repetidamente. Se ele sempre escolhe o estilo mais direto e nunca o mais narrativo, o gerador ajusta as próximas duas opções pra ficarem mais próximas do padrão dele — sem exigir configuração manual.

**Rastro automático:**
Comentário escolhido cai automaticamente numa thread do CRM, ligado ao contacto ou ao post original. Post escolhido cai no Banco de histórias ou direto no Calendário editorial. Sem isso, o sistema vira gerador de texto bonito sem alimentar a métrica que realmente importa: o rastro de interação acumulada.

---

## 7. Módulos identificados nas skills sem equivalente claro no sistema hoje

- **Interview** (preparação STAR, simulação de entrevista/reunião executiva) — sem página equivalente entre as 15. Podia nascer dentro do Concierge.
- **Document-forge** (exportação docx/xlsx/pdf) — motor já testado, pode alimentar exportações do Billing e de relatórios do Analytics/Progresso.
- **Art-director** (identidade visual persistente, rotação de cena, fluxo de refinamento) — não confirmado se o módulo Media já guarda identidade visual por utilizador entre sessões.
- **Compliance-audit** (ISO 27001, Lei 23/11, PCI-DSS, GDPR) — específico do contexto de segurança/hotelaria; não faz sentido no Ghost Profile genérico, pertence ao SecureHotel Pro / SecureHotel Intelligence.

---

*Documento de trabalho — Ghost Profile*
