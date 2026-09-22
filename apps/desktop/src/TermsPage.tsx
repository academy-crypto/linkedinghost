/**
 * Página de Termos de Uso
 *
 * Placeholder para conteúdo jurídico. Substituir por texto aprovado.
 */
export default function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-serif font-bold text-on-surface mb-6">Termos de Uso</h1>
      <p className="text-corpo mb-6">
        Último actualização: [DATA]
      </p>
      <div className="prose prose-invert max-w-none">
        <h2>1. Termos</h2>
        <p>
          Ao aceder ao Ghost Profile, concorda em ser vinculado por estes Termos de Serviço, todas as leis e regulamentos aplicáveis.
        </p>

        <h2>2. Uso Licenciado</h2>
        <p>
          É concedida permissão para utilizar temporariamente uma cópia transitória dos materiais no Ghost Profile apenas para visualização temporária pessoal e não comercial. Esta é a concessão de uma licença, não uma transferência de título, e sob esta licença você não pode:
        </p>
        <ul>
          <li>Modificar ou copiar os materiais;</li>
          <li>Usar os materiais para qualquer finalidade comercial ou exibição pública;</li>
          <li>Tentar descompilar ou fazer engenharia reversa do software;</li>
          <li>Remover qualquer direito de propriedade nos materiais;</li>
          <li>Transferir os materiais para outra pessoa ou «mirror» em qualquer outro servidor.</li>
        </ul>

        <h2>3. Isenção de responsabilidade</h2>
        <p>
          Os materiais no Ghost Profile são fornecidos «tal como estão». O Ghost Profile não oferece garantias, expressas ou implícitas, e, por a,, renuncia e nega outras garantias, incluindo, sem limitação, garantias ou condições implícitas ou de comerciabilidade, adequação a um fim específico, ou não violação de propriedade intelectual ou outra violação de direitos.
        </p>

        <h2>4. Limitações</h2>
        <p>
          Em nenhum caso o Ghost Profile ou os seus fornecedores serão responsáveis por quaisquer danos (incluindo, sem limitação, danos por perda de dados ou lucro, ou devido a interrupção dos negócios) decorrentes do uso ou da incapacidade de usar os materiais no Ghost Profile.
        </p>

        <h2>5. Precisão dos materiais</h2>
        <p>
          Os materiais exibidos no site do Ghost Profile podem incluir erros técnicos, tipográficos ou fotográficos. O Ghost Profile não garante que qualquer material no seu site seja preciso, completo ou actual.
        </p>

        <h2>6. Modificações</h2>
        <p>
          O Ghost Profile pode rever estes termos de serviço do seu site a qualquer momento sem aviso prévio. Ao utilizar este site, você concorda em ficar vinculado à versão atual destes termos de serviço.
        </p>
      </div>
    </div>
  );
}
