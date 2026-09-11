# 🧪 Dados de Teste — Fluxo de Onboarding Ghost Profile

Usa este ficheiro como guia para preencher o onboarding e validar o resultado final gerado.
Copia os valores de um dos perfis abaixo para cada campo do formulário.

---

## Como usar

1. Abre a app em dev: `pnpm run dev` → http://localhost:5173
2. Faz login (qualquer email + password em modo demo)
3. Preenche os 3 passos com os dados de um dos perfis abaixo
4. Clica **"Gerar primeiro rascunho"**
5. Compara o output com o **Resultado Esperado** no final de cada perfil

---

## 🔵 Perfil A — Gestor de Equipa em Scale-up (P2)

### Passo 1 — Conta

| Campo                        | Valor                                                               |
|------------------------------|---------------------------------------------------------------------|
| **Nome da conta**            | `João Mendes`                                                       |
| **Persona**                  | `P2 — Gestor de nível médio`                                        |
| **Objetivos (público-alvo)** | `Gestores de equipa em empresas de tecnologia em crescimento`       |
| **SSI autorreportado**       | `52`                                                                |
| **Tom de voz**               | `direto, sem jargão, com exemplos práticos`                         |

> Clica **Continuar** →

---

### Passo 2 — Regra de Redação

| Campo              | Valor                              |
|--------------------|------------------------------------|
| **Termo proibido** | `Empresa Alfa`                     |
| **Substituto**     | `uma das maiores fintechs do país` |

> Clica **Continuar** →

---

### Passo 3 — História

| Campo         | Valor                                                                                                                    |
|---------------|--------------------------------------------------------------------------------------------------------------------------|
| **Título**    | `Como reduzimos o tempo de onboarding da equipa em 40%`                                                                  |
| **Contexto**  | `Novos colaboradores demoravam 3 semanas a estar autónomos. A equipa estava sobrecarregada com reuniões de integração.` |
| **Facto**     | `Redesenhei o processo com um kit de arranque estruturado em 5 dias: leituras, shadowing e primeiro task real.`          |
| **Número**    | `−40% no tempo até autonomia e −60% no nº de reuniões de integração`                                                    |
| **Categoria** | `win — Resultado / Win`                                                                                                  |

> Clica **Gerar primeiro rascunho** →

---

### ✅ Resultado Esperado (Perfil A)

O motor deverá gerar um post LinkedIn com estrutura **Three Acts**:

```
Reduzi o onboarding da minha equipa em 40%. Sem contratar mais ninguém.

Os novos colaboradores demoravam 3 semanas a estar autónomos.
A equipa perdia dias em reuniões que podiam ser documentos.

Redesenhei o processo com um kit de 5 dias:
→ Dia 1: leituras essenciais
→ Dia 2–3: shadowing com checklist
→ Dia 4: primeiro task real (low-stakes)
→ Dia 5: retrospetiva 1:1

Resultado:
−40% no tempo até autonomia
−60% nas reuniões de integração

O onboarding não é um evento. É um sistema.
O que mudaste no teu processo este ano?

✦ Ghost Profile · Rascunho gerado automaticamente
```

**Gate esperado:** `APPROVED` — história com número real, contexto e facto claros.

---

---

## 🟠 Perfil B — Diretora de Produto (P3)

### Passo 1 — Conta

| Campo                        | Valor                                                         |
|------------------------------|---------------------------------------------------------------|
| **Nome da conta**            | `Ana Costa`                                                   |
| **Persona**                  | `P3 — Diretor / especialista`                                 |
| **Objetivos (público-alvo)** | `CPOs e Product Managers sénior em empresas B2B SaaS`         |
| **SSI autorreportado**       | `71`                                                          |
| **Tom de voz**               | `estratégico, baseado em dados, sem buzzwords`                |

> Clica **Continuar** →

---

### Passo 2 — Regra de Redação

| Campo              | Valor                                       |
|--------------------|---------------------------------------------|
| **Termo proibido** | `Cliente Beta`                              |
| **Substituto**     | `um cliente enterprise do setor financeiro` |

> Clica **Continuar** →

---

### Passo 3 — História

| Campo         | Valor                                                                                                                                   |
|---------------|-----------------------------------------------------------------------------------------------------------------------------------------|
| **Título**    | `A decisão que quase afundou o roadmap — e o que aprendi`                                                                               |
| **Contexto**  | `Lançámos uma feature de relatórios avançados com 4 meses de desenvolvimento. Os dados de mercado apontavam para procura real.`          |
| **Facto**     | `Na semana do launch, o cliente principal disse que não a ia usar. Resolvemos o problema errado — não perguntámos o workflow real.`      |
| **Número**    | `4 meses de desenvolvimento · 0 utilizadores ativos na primeira semana`                                                                 |
| **Categoria** | `decision — Decisão`                                                                                                                    |

> Clica **Gerar primeiro rascunho** →

---

### ✅ Resultado Esperado (Perfil B)

```
Trabalhámos 4 meses numa feature. Na semana do launch, o cliente disse que não a ia usar.

Os dados de mercado apontavam para procura real.
A equipa estava alinhada. O roadmap, limpo.
Ainda assim errámos.

Resolvemos o problema que imaginámos — não o que o cliente vivia.
Não mapeámos o workflow real.

4 meses de trabalho · 0 utilizadores ativos na semana 1.

Mudámos o processo de discovery: agora nenhuma feature entra no sprint
sem 3 entrevistas de contexto documentadas.

Já cometeste este erro?

✦ Ghost Profile · Rascunho gerado automaticamente
```

**Gate esperado:** `APPROVED` — decisão com auto-crítica, facto e aprendizagem concretos.

---

---

## 🟣 Perfil C — Fundador / C-level (P4)

### Passo 1 — Conta

| Campo                        | Valor                                                                   |
|------------------------------|-------------------------------------------------------------------------|
| **Nome da conta**            | `Ricardo Faria`                                                         |
| **Persona**                  | `P4 — C-level / fundador`                                               |
| **Objetivos (público-alvo)** | `Fundadores de startups early-stage e investidores seed/série A`         |
| **SSI autorreportado**       | `83`                                                                    |
| **Tom de voz**               | `visionário mas pragmático, foco em execução`                           |

> Clica **Continuar** →

---

### Passo 2 — Regra de Redação

| Campo              | Valor                          |
|--------------------|--------------------------------|
| **Termo proibido** | `Investidor X`                 |
| **Substituto**     | `um dos nossos lead investors` |

> Clica **Continuar** →

---

### Passo 3 — História

| Campo         | Valor                                                                                                                                     |
|---------------|-------------------------------------------------------------------------------------------------------------------------------------------|
| **Título**    | `Recusei €2M de investimento. Foi a melhor decisão que tomei`                                                                             |
| **Contexto**  | `Estávamos a fechar uma ronda seed. Um dos nossos lead investors ofereceu o dobro do que precisávamos — com condições que mudavam o produto.` |
| **Facto**     | `Recusei. Ficámos com menos capital e mais controlo. 18 meses depois atingimos break-even sem nova ronda.`                                |
| **Número**    | `€2M recusados · break-even em 18 meses · sem diluição adicional`                                                                        |
| **Categoria** | `vision — Visão`                                                                                                                          |

> Clica **Gerar primeiro rascunho** →

---

### ✅ Resultado Esperado (Perfil C)

```
Recusei €2M de investimento. Não me arrependo.

Tínhamos uma oferta para o dobro do que precisávamos.
Era a ronda mais fácil que já vi.
As condições mudavam o produto que queríamos construir.

Disse não.
Ficámos com menos runway e mais clareza estratégica.

18 meses depois: break-even.
Sem nova ronda. Sem diluição.

Capital resolve problemas de curto prazo.
Direção resolve o longo prazo.

Às vezes a melhor alavancagem é saber o que não aceitar.

✦ Ghost Profile · Rascunho gerado automaticamente
```

**Gate esperado:** `APPROVED` — facto concreto, número real, narrativa com tensão e resolução claras.

---

---

## ⚠️ Casos de Teste de Erro (Gate Failures)

Usa estes dados para verificar que o sistema recusa posts problemáticos:

### Erro 1 — História demasiado vaga (sem número, sem contexto específico)

| Campo         | Valor                        |
|---------------|------------------------------|
| **Título**    | `Coisas que aprendi`         |
| **Contexto**  | `Aprendi muito no trabalho`  |
| **Facto**     | `As coisas correram bem`     |
| **Número**    | *(vazio)*                    |
| **Categoria** | `learning`                   |

**Resultado esperado:** Gate com status `WARNING` ou `REJECTED` — corpo vago, sem facto específico e sem número.

---

### Erro 2 — SSI inválido (fora do intervalo 0–100)

No **Passo 1**, preenche o campo SSI com:

| Campo                  | Valor |
|------------------------|-------|
| **SSI autorreportado** | `150` |

**Resultado esperado:** Erro de validação imediato → _"SSI deve estar entre 0 e 100"_ (regra `SSI-01` aplicada em `parseSsi`).

---

### Erro 3 — Termo de redação proibido sem substituto (passo 2 ignorado)

Preenche o **Passo 2** apenas com o termo proibido e deixa o substituto em branco:

| Campo              | Valor            |
|--------------------|------------------|
| **Termo proibido** | `ClienteSecreto` |
| **Substituto**     | *(vazio)*        |

**Comportamento esperado:** O botão **Continuar** permanece ativo (substituto é opcional), mas o rascunho gerado não terá redação aplicada (o termo aparece sem máscara).

---

## 🗂️ Referência de Campos e Valores Válidos

### Personas disponíveis (`PersonaType`)

| Valor | Label                     | Foco de conteúdo                              |
|-------|---------------------------|-----------------------------------------------|
| `P1`  | Início de carreira         | aprendizagens, crescimento pessoal            |
| `P2`  | Gestor de nível médio      | liderança de equipa, processos                |
| `P3`  | Diretor / especialista     | decisões estratégicas, expertise técnica      |
| `P4`  | C-level / fundador         | visão, cultura, resultados de negócio         |
| `P5`  | Porta-voz institucional    | branding corporativo, eventos, parceiros      |

### Categorias de história (`StoryCategory`)

| Valor      | Label               | Melhor persona |
|------------|---------------------|----------------|
| `learning` | Aprendizagem        | P1             |
| `decision` | Decisão tomada      | P2, P3         |
| `team`     | Liderança de equipa | P2             |
| `failure`  | Erro / Lição        | qualquer       |
| `win`      | Resultado / Win     | P3             |
| `vision`   | Visão / Estratégia  | P4             |
| `brand`    | Marca institucional | P5             |

### SSI — Escala de referência LinkedIn

| Intervalo | Nível                      |
|-----------|----------------------------|
| 0–25      | Básico / sem presença      |
| 26–50     | Em desenvolvimento         |
| 51–70     | Ativo e relevante          |
| 71–85     | Top 10% da área            |
| 86–100    | Líder de influência        |

### Gate de qualidade — Checks aplicados

O motor aplica **11 verificações** ao rascunho antes de classificar como `APPROVED`:

| Check                     | O que verifica                                          |
|---------------------------|---------------------------------------------------------|
| Comprimento mínimo        | Post tem pelo menos 100 caracteres                      |
| Comprimento máximo        | Post tem no máximo 3000 caracteres (limite LinkedIn)    |
| Não começa com "Eu"       | Evita abertura egocêntrica                             |
| Tem quebras de linha      | Estrutura visual legível                                |
| Sem termos proibidos      | Regras de redação aplicadas corretamente                |
| Tem hook na abertura      | Primeira linha cria tensão ou curiosidade               |
| Tem call-to-action        | Termina com pergunta ou convite à interação             |
| Keywords presentes        | Contém pelo menos 1 keyword do perfil                   |
| Sem jargão excessivo      | Não abusa de buzzwords empresariais                     |
| Fact-check básico         | Contém pelo menos um facto específico ou número         |
| Sem repetição de blocos   | Não repete os mesmos parágrafos                         |
