---
name: Ghost Profile Design System
colors:
  surface: '#111417'
  surface-dim: '#111417'
  surface-bright: '#36393e'
  surface-container-lowest: '#0b0e12'
  surface-container-low: '#191c20'
  surface-container: '#1d2024'
  surface-container-high: '#272a2e'
  surface-container-highest: '#323539'
  on-surface: '#e1e2e8'
  on-surface-variant: '#c6c6ca'
  inverse-surface: '#e1e2e8'
  inverse-on-surface: '#2e3135'
  outline: '#8f9094'
  outline-variant: '#45474a'
  surface-tint: '#c6c6ca'
  primary: '#c6c6ca'
  on-primary: '#2f3034'
  primary-container: '#121417'
  on-primary-container: '#7d7e82'
  inverse-primary: '#5d5e62'
  secondary: '#c1cab3'
  on-secondary: '#2b3323'
  secondary-container: '#444c3a'
  on-secondary-container: '#b3bca5'
  tertiary: '#dac76a'
  on-tertiary: '#393000'
  tertiary-container: '#bdac52'
  on-tertiary-container: '#4a3f00'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#e2e2e6'
  primary-fixed-dim: '#c6c6ca'
  on-primary-fixed: '#1a1c1f'
  on-primary-fixed-variant: '#45474a'
  secondary-fixed: '#dde6ce'
  secondary-fixed-dim: '#c1cab3'
  on-secondary-fixed: '#171e0f'
  on-secondary-fixed-variant: '#414938'
  tertiary-fixed: '#f7e382'
  tertiary-fixed-dim: '#dac769'
  on-tertiary-fixed: '#211b00'
  on-tertiary-fixed-variant: '#524700'
  background: '#111417'
  on-background: '#e1e2e8'
  surface-variant: '#323539'
typography:
  headline-xl:
    fontFamily: Libre Caslon Text
    fontSize: 48px
    fontWeight: '700'
    lineHeight: '1.1'
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Libre Caslon Text
    fontSize: 32px
    fontWeight: '600'
    lineHeight: '1.2'
  headline-lg-mobile:
    fontFamily: Libre Caslon Text
    fontSize: 24px
    fontWeight: '600'
    lineHeight: '1.2'
  body-md:
    fontFamily: Hanken Grotesk
    fontSize: 16px
    fontWeight: '400'
    lineHeight: '1.6'
  mono-metrics:
    fontFamily: JetBrains Mono
    fontSize: 14px
    fontWeight: '500'
    lineHeight: '1'
    letterSpacing: 0.05em
  label-caps:
    fontFamily: Hanken Grotesk
    fontSize: 12px
    fontWeight: '700'
    lineHeight: '1'
    letterSpacing: 0.1em
spacing:
  unit: 4px
  gutter: 24px
  margin-desktop: 64px
  margin-mobile: 16px
  sidebar-width: 280px
---

## Brand & Style

Este design system é fundamentado na sobriedade e na precisão técnica, projetado especificamente para Diretores de Segurança e profissionais de alto escalão. A estética funde o rigor de um **estúdio editorial** com a clareza funcional de ferramentas de infraestrutura crítica.

O objetivo emocional é evocar autoridade silenciosa, confiança técnica e foco absoluto. A interface evita qualquer distração visual supérflua, utilizando o espaço em branco (ou espaço negativo) como uma ferramenta de hierarquia. O estilo é uma mistura de **Minimalismo Estrutural** com **Brutalismo Refinado**: grids assimétricos, tipografia imponente e ausência total de efeitos de profundidade artificiais como glassmorphism ou sombras suaves excessivas.

## Colors

A paleta é centrada em uma base de **Dark Graphite** profundo, proporcionando um ambiente de baixo esforço visual para análise de dados prolongada. 

- **Primária (Base):** Graphite escuro para fundos principais.
- **Secundária (Olive):** Verde oliva fechado, utilizado para elementos de status estável e superfícies secundárias.
- **Destaque (Aged Gold):** Ouro envelhecido, aplicado estritamente em CTAs primários e indicadores de performance de elite.
- **Sinalização:** Para alertas e cards de sidebar, utiliza-se o verde oliva saturado ou o ouro em bordas laterais. Substituímos o vermelho de erro por tons de ocre profundo ou oliva vibrante para manter a sobriedade sem perder a urgência.

Não são permitidos gradientes vibrantes, azuis elétricos ou tons de laranja neon.

## Typography

A tipografia é o principal motor da narrativa editorial do design system. 

1.  **Headings (Libre Caslon Text):** Uma serifada forte que comunica tradição e autoridade editorial. Usada em títulos de seções e grandes métricas de impacto.
2.  **Body (Hanken Grotesk):** Uma sans-serif moderna, geométrica e extremamente legível, garantindo clareza técnica em blocos de texto.
3.  **Data/Technical (JetBrains Mono):** Utilizada exclusivamente para scores de SSI, contagens de caracteres e metadados. O mono reforça a natureza técnica do produto.

O contraste entre a serifa clássica e o mono técnico cria a tensão visual necessária para o posicionamento de marca.

## Layout & Spacing

O layout abandona a simetria centralizada em favor de uma **composição assimétrica**. 

- **Grid:** Sistema de 12 colunas para desktop, mas com uso pesado de offsets. A coluna da esquerda ou direita é frequentemente reservada para metadados ou "alert cards" de sidebar.
- **Densidade:** Alta densidade de informação, similar ao Linear, mas com respiro editorial (margens amplas em torno de blocos de texto serifados).
- **Tabs:** Utilizadas para separação clara de contextos (ex: Estratégia vs. Analytics) sem a necessidade de navegação profunda.
- **Mobile:** Reflow para coluna única, priorizando métricas mono no topo, seguidas pelo conteúdo editorial.

## Elevation & Depth

Este design system é inerentemente **plano (flat)**. A profundidade não é comunicada por sombras, mas por **camadas tonais** e bordas.

1.  **Camadas:** O fundo principal é o Graphite mais escuro. Painéis e inputs usam uma variação ligeiramente mais clara (Surface-1).
2.  **Bordas:** Em vez de sombras, utilizamos bordas finas (1px) com baixa opacidade para definir contêineres. 
3.  **Sidebar Alerts:** Cards de alerta não flutuam; eles são ancorados e possuem uma borda esquerda sólida de 3px na cor de destaque (Olive ou Gold) para atrair o olhar de forma linear e estruturada.

## Shapes

A linguagem de formas é **ortogonal e rígida**. 

- **Cantos vivos (0px):** Todos os botões, campos de entrada e cards utilizam cantos retos para reforçar a estética técnica e de segurança. 
- **Exceção:** Pequenos elementos de status (chips) podem ter uma leve curvatura de 2px apenas para diferenciá-los de elementos interativos principais, mas a diretriz geral é a dureza geométrica.

## Components

- **Buttons:** Estritamente retangulares. O botão primário utiliza fundo Aged Gold com texto Graphite. O secundário é apenas contorno (ghost) com borda Olive.
- **Sidebar Alert Cards:** Sem fundo ou com fundo sutilmente diferente; obrigatoriamente com borda sólida à esquerda (3px). O texto interno deve ser direto, em português formal.
- **Input Fields:** Apenas uma linha inferior ou contorno total fino. O rótulo (label) deve estar sempre em JetBrains Mono, caixa alta, tamanho reduzido.
- **Lists:** Listagens de leads ou posts seguem um estilo de tabela minimalista, com separadores horizontais finos e dados alinhados à direita em fonte mono.
- **Icons:** Devem ser ultra-finos (stroke de 1px ou 1.5px), sem preenchimento, mantendo ângulos retos sempre que possível.
- **Evitar:** Ícones de check circulares verdes genéricos; use indicadores textuais ou glifos técnicos minimalistas.
- **Tabs:** Estilo "Underline" ou "Block Fill" sólido para o estado ativo, sem arredondamento.