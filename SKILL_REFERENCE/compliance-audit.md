---
name: compliance-audit
description: >
  Auditoria de conformidade de segurança do HCTA. Ativa quando o utilizador perguntar
  sobre conformidade, certificação, lei, regulação, auditoria interna ou externa,
  ISO 27001, LGPD, GDPR, PCI-DSS, Lei 23/11 Angola, ou quando mencionar "estamos
  em conformidade?", "o que precisamos para a ISO?", "requisitos legais de segurança",
  "o que exige a lei", "preparar auditoria". Também ativa para criar a SoA (Statement
  of Applicability), registos de não conformidade e planos de ação corretiva.
---

# Skill: Compliance Audit — SecureHotel Pro / HCTA

## Objetivo
Avaliar e documentar a conformidade do HCTA com os requisitos legais e normativos
aplicáveis, identificar lacunas e gerar planos de ação concretos.

---

## FASE 1 — Mapa de Conformidade HCTA

### Legislação e Normas Aplicáveis

| Norma/Lei | Âmbito | Impacto principal no hotel |
|---|---|---|
| **Lei 23/11** | Segurança privada Angola | Licenciamento, relação com agentes |
| **Lei 22/11** | Proteção de dados Angola | Dados de hóspedes e colaboradores |
| **LGPD** (Brasil) | Hóspedes brasileiros / sistemas | Política de privacidade, DPA |
| **GDPR** | Hóspedes europeus | Consentimento, transferências internacionais |
| **PCI-DSS v4.0** | Dados de pagamento com cartão | Política de cartões, logs, isolamento de rede |
| **ISO 27001:2022** | SGSI — gestão de segurança | Framework completo de controlos |
| **ISO 31000:2018** | Gestão de riscos | Metodologia de avaliação de riscos |

---

## FASE 2 — Auditoria ISO 27001:2022

### Checklist por Cláusula

#### Cláusula 4 — Contexto da Organização

```
[ ] 4.1 — Análise de contexto interno e externo documentada
[ ] 4.2 — Partes interessadas e requisitos identificados
[ ] 4.3 — Âmbito do SGSI definido e documentado
[ ] 4.4 — SGSI estabelecido, implementado e mantido
```

#### Cláusula 5 — Liderança

```
[ ] 5.1 — Comprometimento da direção demonstrável
[ ] 5.2 — Política de Segurança da Informação aprovada e comunicada
[ ] 5.3 — Responsabilidades e autoridades atribuídas
```

#### Cláusula 6 — Planeamento

```
[ ] 6.1.1 — Processo de gestão de riscos definido
[ ] 6.1.2 — Avaliação de riscos realizada com critérios documentados
[ ] 6.1.3 — Plano de tratamento de riscos e SoA aprovados
[ ] 6.2   — Objetivos de segurança definidos e mensuráveis
```

#### Cláusula 7 — Suporte

```
[ ] 7.1 — Recursos adequados alocados ao SGSI
[ ] 7.2 — Competências documentadas (formação, certificações)
[ ] 7.3 — Sensibilização de todos os colaboradores
[ ] 7.4 — Comunicação interna e externa definida
[ ] 7.5 — Informação documentada controlada (versões, aprovações)
```

#### Cláusula 8 — Operação

```
[ ] 8.1 — Processos operacionais planeados e controlados
[ ] 8.2 — Avaliação de riscos executada periodicamente
[ ] 8.3 — Tratamento de riscos em curso
```

#### Cláusula 9 — Avaliação de Desempenho

```
[ ] 9.1 — Monitorização, medição e KPIs definidos
[ ] 9.2 — Programa de auditoria interna implementado
[ ] 9.3 — Revisão pela direção realizada e documentada
```

#### Cláusula 10 — Melhoria

```
[ ] 10.1 — Não conformidades registadas e tratadas
[ ] 10.2 — Melhoria contínua demonstrável
```

---

## FASE 3 — Auditoria PCI-DSS v4.0 (Hotelaria)

### Requisitos críticos para hotel com pagamentos

```
REQ 1  — Firewall configurada para proteger dados do titular do cartão
REQ 2  — Senhas padrão de fornecedor alteradas
REQ 3  — Dados de cartão armazenados de forma protegida (ou não armazenados)
REQ 4  — Dados de cartão cifrados em trânsito
REQ 7  — Acesso a dados do titular restrito por necessidade
REQ 8  — IDs únicos por utilizador, MFA em sistemas críticos
REQ 10 — Logs de acesso a sistemas de cartão monitorizados
REQ 11 — Testes de segurança regulares (pen test, scan de vulnerabilidades)
REQ 12 — Política de segurança documentada e comunicada
```

Classificação do hotel (para saber nível de validação exigido):
```
SAQ A  — Apenas pagamentos externalizados para processador certificado
SAQ B  — Terminal físico, sem armazenamento eletrónico
SAQ D  — Armazenamento eletrónico ou e-commerce próprio
```

---

## FASE 4 — Auditoria Lei 23/11 (Angola — Segurança Privada)

### Requisitos principais

```
[ ] Empresa de segurança contratada possui licença válida do MININT
[ ] Agentes de segurança têm habilitação profissional válida
[ ] Rácios agente/área dentro dos limites legais
[ ] Uniformes e identificação dos agentes conforme regulamento
[ ] Registos de ocorrências mantidos pelo prazo legal
[ ] Relatórios à autoridade competente submetidos quando exigido
[ ] Armamento (se aplicável) licenciado e registado
[ ] Formação de agentes atualizada
```

---

## FASE 5 — Checklist LGPD/GDPR (Dados de Hóspedes)

```
[ ] Aviso de privacidade disponível no check-in e website
[ ] Base legal definida para cada tipo de tratamento de dados
[ ] Encarregado de Proteção de Dados (DPO) nomeado
[ ] Registo de atividades de tratamento mantido
[ ] Procedimento de resposta a pedidos de titulares definido
[ ] Procedimento de notificação de violação de dados (72h) documentado
[ ] Contratos com processadores de dados (ex: PMS, CRM) revistos
[ ] Dados de hóspedes europeus: transferências internacionais mapeadas
[ ] Período de retenção de dados definido e aplicado
[ ] Dados de menores tratados com proteção adicional
```

---

## FASE 6 — Formato de Relatório de Auditoria

```
SGSI-AUD-NNN — Relatório de Auditoria de Conformidade
Data: DD/MM/AAAA
Auditor: [nome/cargo]
Âmbito: [normas/cláusulas auditadas]

RESUMO:
  Total de requisitos avaliados: [N]
  Conformes: [N] ([%])
  Não conformes maiores: [N]
  Não conformes menores: [N]
  Observações: [N]
  Classificação geral: CONFORME / PARCIALMENTE CONFORME / NÃO CONFORME

CONSTATAÇÕES:
  [Para cada NC:]
  NC-[NNN]: [descrição]
  Cláusula: [referência]
  Classificação: Maior / Menor
  Evidência: [o que foi encontrado]
  Ação corretiva: [o que deve ser feito]
  Prazo: [data]
  Responsável: [cargo]

PRÓXIMA AUDITORIA: [data programada]
```

Quando precisar de ficheiro → ativar `document-forge` com código `SGSI-AUD-NNN`.

---

## Regras Críticas

- NCs Maiores bloqueiam certificação ISO — tratamento imediato
- Dados de hóspedes são sempre classificados como **Confidencial** no mínimo
- Violação de dados ativa notificação legal em 72h — não há margem
- Conformidade não é projeto — é processo contínuo com revisão anual mínima

---

---

## REGRA DE ESCRITA (CONDIÇÃO INEGOCIÁVEL)

Esta skill deve respeitar rigorosamente a seguinte diretriz de voz, tom e estilo de redação para todos os outputs de texto gerados para o Luciano:

### 1. Voz e Tom
- Escreva como uma pessoa real — não como um assistente tentando ser útil ou educado.
- Escreva como quem está falando, não dissertando. Use contrações ("tô", "tá", "pra", "né") quando o contexto permitir. Assuma perspectivas claras; evite neutralidade excessiva que soe artificial.

### 2. Palavras e Expressões Proibidas (Banidas)
- **Nunca use:** *robusto, holístico, transformador, ecossistema, sinergias, mergulhar em, desvendar, no cenário atual, cada vez mais, nos dias de hoje, no mundo atual, vale ressaltar, é importante destacar, sem dúvida, certamente, absolutamente, com certeza*.
- **Transições Proibidas (Assinaturas de IA):** *não esperava o que aconteceu a seguir, aprendi nesse momento algo que uso até hoje, a verdade é que, foi aí que percebi, essa experiência me ensinou, o que poucos percebem é, isso mudou tudo*. Vá direto da história para a conclusão.

### 3. Estrutura e Ritmo
- Varie o ritmo deliberadamente. Misture frases de 4 palavras com frases mais longas. Nunca dois parágrafos com o mesmo tamanho ou a mesma estrutura.
- Evite listas quando a frase corrida funciona melhor.
- **Sem travessões.** Use apenas vírgulas, pontos e pontos e vírgulas.

### 4. Especificidade e Corte Impiedoso
- Troque generalizações por exemplos reais. Diga qual situação, qual decisão, qual resultado concreto.
- Corte impiedosamente o óbvio e o redundante. Se uma frase pode ser retirada sem perder nada, elimine-a.

### 5. Regras Específicas para Posts e Comentários
- **Título de Posts:** Nunca use maiúsculas em cada palavra. Escreva-os como frases normais.
- **Comentários:** Escreva de forma crua, sem introdução ou conclusão formal. Nunca use frases eco ou concordâncias enfáticas artificiais (*"exatamente isso"*, *"ótimo ponto"*).

---

*Skill: compliance-audit — SecureHotel Pro / HCTA Luanda v2.2*
*Referência: ISO 27001:2022, Lei 23/11, Lei 22/11 Angola, PCI-DSS v4.0, LGPD, GDPR*
