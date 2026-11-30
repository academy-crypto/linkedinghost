/**
 * Página de Tratamento de Dados (Data Processing Agreement)
 */
export default function DataProcessingPage() {
  return (
    <article className="max-w-3xl mx-auto space-y-6">
      <header className="border-b border-outline-variant pb-4">
        <h1 className="font-serif text-2xl font-medium text-on-surface tracking-tight">
          Tratamento de Dados
        </h1>
        <p className="mt-1 font-mono text-xs text-on-surface-variant">
          Última atualização: Setembro de 2026
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          1. Definições
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <strong className="font-semibold text-on-surface">Dados Pessoais:</strong> Qualquer informação relativa a uma pessoa singular identificada ou identificável.
        </p>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <strong className="font-semibold text-on-surface">Utilizador (Cliente):</strong> A pessoa singular ou entidade titular do workspace no Ghost Profile.
        </p>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <strong className="font-semibold text-on-surface">Ghost Profile:</strong> A plataforma responsável pelo tratamento técnico dos dados no âmbito da prestação do serviço.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          2. Finalidades do Tratamento
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          O Ghost Profile trata dados pessoais exclusivamente para as seguintes finalidades:
        </p>
        <ul className="list-disc pl-5 space-y-2 font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <li>
            <strong className="font-semibold text-on-surface">Gestão de Conta:</strong> Autenticação, manutenção de sessões e isolamento por workspace.
          </li>
          <li>
            <strong className="font-semibold text-on-surface">Processamento de Conteúdo:</strong> Armazenamento de rascunhos, regras de redação, evidências e histórico de publicações.
          </li>
          <li>
            <strong className="font-semibold text-on-surface">Integração Oficial LinkedIn:</strong> Publicação via API oficial após aprovação humana explícita.
          </li>
          <li>
            <strong className="font-semibold text-on-surface">Segurança:</strong> Prevenção de acesso não autorizado, cifragem de credenciais OAuth e auditoria de entregas.
          </li>
          <li>
            <strong className="font-semibold text-on-surface">Suporte:</strong> Atendimento a pedidos de suporte técnico e demonstração.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          3. Base Jurídica
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          O tratamento de dados baseia-se na execução do contrato de prestação de serviços, no consentimento explícito do utilizador (nomeadamente para ligações OAuth) e no interesse legítimo de segurança operacional.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          4. Prazos de Conservação
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Os dados são conservados enquanto a conta estiver ativa. Após cancelamento e pedido de eliminação, os dados são removidos ou anonimizados após um período máximo de retenção de 30 dias.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          5. Direitos dos Utilizadores
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Os utilizadores têm direito a:
        </p>
        <ul className="list-disc pl-5 space-y-2 font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <li>Aceder aos seus dados pessoais;</li>
          <li>Solicitar a retificação ou eliminação dos dados;</li>
          <li>Opor-se ao tratamento nos termos da lei;</li>
          <li>Solicitar a portabilidade dos dados do workspace;</li>
          <li>Retirar o consentimento de integrações OAuth a qualquer momento.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          6. Transferência Internacional
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Quando ocorra transferência internacional de dados através de subprocessadores cloud, é assegurado um nível adequado de proteção através de cláusulas contratuais padrão e cifragem em trânsito e em repouso.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          7. Contacto
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Para exercer os seus direitos ou esclarecer dúvidas sobre o tratamento de dados, contacte:{" "}
          <a
            href="mailto:privacidade@ghostprofile.app"
            className="text-primary underline underline-offset-2 hover:text-primary-active"
          >
            privacidade@ghostprofile.app
          </a>
        </p>
      </section>
    </article>
  );
}
