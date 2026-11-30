/**
 * Página de Termos de Uso
 */
export default function TermsPage() {
  return (
    <article className="max-w-3xl mx-auto space-y-6">
      <header className="border-b border-outline-variant pb-4">
        <h1 className="font-serif text-2xl font-medium text-on-surface tracking-tight">
          Termos de Uso
        </h1>
        <p className="mt-1 font-mono text-xs text-on-surface-variant">
          Última atualização: Setembro de 2026
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          1. Aceitação dos Termos
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Ao criar conta ou aceder ao Ghost Profile, o utilizador e a respetiva organização concordam com estes Termos de Uso e com toda a legislação aplicável à utilização do serviço SaaS.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          2. Licença de Utilização Comercial
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          É concedida uma licença limitada, não exclusiva e intransmissível para utilizar a plataforma Ghost Profile em nome próprio ou da sua organização, de acordo com o plano subscrito e para gestão editorial autorizada dos respetivos perfis. Sob esta licença, não é permitido:
        </p>
        <ul className="list-disc pl-5 space-y-2 font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          <li>Copiar, redistribuir ou revender o software ou a interface da plataforma como produto autónomo;</li>
          <li>Descompilar, efetuar engenharia reversa ou contornar mecanismos de controlo de acesso e isolamento RLS;</li>
          <li>Utilizar a plataforma para automação abusiva, spam ou scraping fora das APIs oficiais autorizadas;</li>
          <li>Remover avisos de propriedade intelectual ou partilhar credenciais de acesso fora dos membros autorizados do workspace.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          3. Aprovação Humana e Isenção de Garantias
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          O utilizador mantém responsabilidade integral pela revisão final e aprovação explícita de todo o conteúdo publicado através da sua conta. Na extensão máxima permitida pela lei aplicável, o Ghost Profile é fornecido «tal como está», pelo que renuncia a garantias implícitas de adequação a um fim específico ou resultados comerciais de terceiros nas redes sociais ligadas.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          4. Limitação de Responsabilidade
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Em nenhum caso o Ghost Profile ou os seus fornecedores serão responsáveis por danos indiretos, perda de lucros, perda de dados ou interrupção de negócio decorrentes da utilização ou indisponibilidade temporária de APIs externas de terceiros.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          5. Precisão e Disponibilidade
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Estimativas operacionais apresentadas na aplicação (como tendência estimada de SSI) baseiam-se exclusivamente na atividade registada no workspace e não substituem métricas oficiais das plataformas externas.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-medium text-on-surface">
          6. Modificações
        </h2>
        <p className="font-sans text-sm leading-relaxed text-on-surface-variant max-w-[70ch]">
          Estes termos podem ser atualizados para refletir alterações legais ou evoluções do serviço, sendo a data de atualização indicada no topo desta página.
        </p>
      </section>
    </article>
  );
}
