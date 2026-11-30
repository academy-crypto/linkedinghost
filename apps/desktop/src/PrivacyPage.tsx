/**
 * Página de Política de Privacidade
 */
export default function PrivacyPage() {
  return (
    <article className="max-w-3xl mx-auto space-y-6">
      <header className="border-b border-outline-variant pb-4">
        <h1 className="font-serif text-2xl font-medium text-on-surface tracking-tight">
          Política de Privacidade
        </h1>
        <p className="mt-1 font-mono text-xs text-on-surface-variant">
          Última atualização: Setembro de 2026
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          1. Recolha de Informações
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Recolhemos apenas as informações estritamente necessárias para operar a sua conta, isolar o seu workspace editorial e executar as publicações que aprovar explicitamente.
        </p>
        <h3 className="font-sans text-sm font-semibold text-on-surface pt-1">
          Categorias de dados tratados:
        </h3>
        <ul className="list-disc pl-5 space-y-2 font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <li>
            <strong className="font-semibold text-on-surface">Dados de conta:</strong> Endereço de e-mail, nome de apresentação e identificadores da sessão de autenticação.
          </li>
          <li>
            <strong className="font-semibold text-on-surface">Conteúdo e configuração editorial:</strong> Voz, regras de redação, histórias do Story Bank, rascunhos, calendário e registos de tentativas de entrega.
          </li>
          <li>
            <strong className="font-semibold text-on-surface">Integrações autorizadas:</strong> Identificador público e tokens OAuth cifrados do LinkedIn (ou outros canais ligados por si) exclusivamente após consentimento explícito.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          2. Utilização dos Dados
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          O Ghost Profile utiliza os dados recolhidos exclusivamente para:
        </p>
        <ul className="list-disc pl-5 space-y-2 font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <li>Operar o editor, os gates determinísticos de qualidade/evidência e a fila de agendamento;</li>
          <li>Publicar conteúdos nas redes ligadas apenas após aprovação humana explícita;</li>
          <li>Notificar sobre alterações operacionais, segurança ou estado de entregas;</li>
          <li>Prestar suporte técnico e responder a pedidos de demonstração.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          3. Isolamento e Segurança dos Dados
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Cada workspace é isolado por políticas de Row Level Security (RLS) na base de dados. Segredos e tokens OAuth são cifrados server-side e nunca são expostos em logs de cliente nem partilhados entre contas.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          4. Transferência e Conservação
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Os dados são processados com salvaguardas contratuais e técnicas adequadas durante a vigência da conta e eliminados ou anonimizados após encerramento, respeitando obrigações legais aplicáveis.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          5. Divulgação Legal
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          O Ghost Profile não comercializa dados pessoais nem conteúdos editoriais. A divulgação só ocorre quando exigida por lei ou ordem válida de autoridade competente.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          6. Os Seus Direitos
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Tem o direito de aceder, retificar, exportar ou solicitar a eliminação dos seus dados pessoais, bem como revogar integrações OAuth a qualquer momento. Para exercer estes direitos, escreva para{" "}
          <a
            href="mailto:privacidade@ghostprofile.app"
            className="text-primary underline underline-offset-2 hover:text-primary-active"
          >
            privacidade@ghostprofile.app
          </a>
          .
        </p>
      </section>
    </article>
  );
}
