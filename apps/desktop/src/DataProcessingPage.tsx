/**
 * Página de Tratamento de Dados (Data Processing Agreement)
 *
 * Placeholder para conteúdo jurídico. Substituir por texto aprovado.
 */
export default function DataProcessingPage() {
  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-serif font-bold text-on-surface mb-6">Tratamento de Dados</h1>
      <p className="text-corpo mb-6">
        Última actualização: [DATA]
      </p>
      <div className="prose prose-invert max-w-none">
        <h2>1. Definições</h2>
        <p>
          <strong>Dados Pessoais:</strong> Qualquer informação relativa a uma pessoa singular identificada ou identificável.
        </p>
        <p>
          <strong>Utilizador (Cliente):</strong> A pessoa singular ou entidade que utiliza o Ghost Profile.
        </p>
        <p>
          <strong>Ghost Profile:</strong> O controlador dos dados que processa dados pessoais em nome dos utilizadores.
        </p>

        <h2>2. Finalidades do Tratamento</h2>
        <p>
          O Ghost Profile processa dados pessoais para as seguintes finalidades:
        </p>
        <ul>
          <li><strong>Gestão de Conta:</strong> Autenticação, manutenção de sessões e personalização.</li>
          <li><strong>Processamento de Conteúdo:</strong> Armazenamento de rascunhos, calendários editoriais e histórico de publicações.</li>
          <li><strong>Integração LinkedIn:</strong> Publicação oficial via API do LinkedIn após aprovação explícita.</li>
          <li><strong>Segurança:</strong> Proteção contra acesso não autorizado e prevenção de fraude.</li>
          <li><strong>Suporte:</strong> Atendimento a pedidos de suporte e resolução de problemas.</li>
        </ul>

        <h2>3. Base Jurídica</h2>
        <p>
          O tratamento de dados é baseado no cumprimento do contrato de prestação de serviços, no consentimento explícito do utilizador (nomeadamente para integração com LinkedIn) e em interesses legítimos (segurança, melhoria do serviço).
        </p>

        <h2>4. Prazos de Conservação</h2>
        <p>
          Os dados pessoais são conservados enquanto a conta estiver ativa. Após cancelamento da conta, os dados são apagados ou anonimizados após um período de retenção de 30 dias.
        </p>

        <h2>5. Direitos dos Utilizadores</h2>
        <p>
          Os utilizadores têm direito a:
        </p>
        <ul>
          <li>Aceder aos seus dados;</li>
          <li>Solicitar a retificação ou eliminação dos dados;</li>
          <li>Opor-se ao tratamento;</li>
          <li>Solicitar a portabilidade dos dados;</li>
          <li>Retirar o consentimento a qualquer momento.</li>
        </ul>

        <h2>6. Transferência Internacional</h2>
        <p>
          Os dados são processados em servidores dentro da União Europeia. Caso haja necessidade de transferência para fora da UE, será garantido um nível adequado de proteção.
        </p>

        <h2>7. Contacto</h2>
        <p>
          Para exercer os seus direitos ou questionar sobre o tratamento de dados, contacte: <a href="mailto:dpo@ghostprofile.example" className="text-primary">dpo@ghostprofile.example</a>
        </p>
      </div>
    </div>
  );
}
