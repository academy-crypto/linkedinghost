/**
 * Página de Política de Privacidade
 *
 * Placeholder para conteúdo jurídico. Substituir por texto aprovado.
 */
export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-serif font-bold text-on-surface mb-6">Política de Privacidade</h1>
      <p className="text-corpo mb-6">
        Último actualização: [DATA]
      </p>
      <div className="prose prose-invert max-w-none">
        <h2>1. Coleta de Informações</h2>
        <p>
          Podemos coletar vários tipos de informações para diversos fins para fornecer e melhorar nosso serviço a você.
        </p>

        <h3>Tipos de dados coletados:</h3>
        <ul>
          <li><strong>Dados Pessoais:</strong> Endereço de e-mail, nome, nome de utilizador, endereço IP e dados de localização.</li>
          <li><strong>Dados de Uso:</strong> Informações sobre como o serviço é acessado e usado, incluindo frequência de visitas e páginas visitadas.</li>
          <li><strong>Integrações de Terceiros:</strong> Informações públicas do perfil do LinkedIn quando você se autentica.</li>
        </ul>

        <h2>2. Utilização dos Dados</h2>
        <p>
          O Ghost Profile utiliza os dados coletados para várias finalidades:
        </p>
        <ul>
          <li>Fornecer e manter o serviço;</li>
          <li>Notificá-lo sobre alterações em nosso serviço;</li>
          <li>Permitir sua participação em recursos interativos;</li>
          <li>Fornecer suporte ao cliente;</li>
          <li>Coletar análises ou informações valiosas para melhorar o serviço.</li>
        </ul>

        <h2>3. Segurança dos Dados</h2>
        <p>
          A segurança dos seus dados é importante para nós, mas lembre-se que nenhum método de transmissão pela Internet ou método de armazenamento eletrónico é 100% seguro. Enquanto nos esforçamos para usar meios comercialmente aceitáveis para proteger seus Dados Pessoais, não podemos garantir sua segurança absoluta.
        </p>

        <h2>4. Transferência de Dados</h2>
        <p>
          A sua informação, incluindo Dados Pessoais, pode ser transferida para computadores fora do seu estado, província, país ou outra jurisdição governamental onde as leis de proteção de dados podem diferir das da sua jurisdição.
        </p>

        <h2>5. Divulgação de Dados</h2>
        <p>
          Sob certas circunstâncias, o Ghost Profile pode ser obrigado a divulgar seus Dados Pessoais se exigido por lei ou em resposta a solicitações válidas por autoridades públicas.
        </p>

        <h2>6. Seus Direitos</h2>
        <p>
          Você tem o direito de acessar, corrigir, apagar ou exportar os seus dados pessoais. Entre em contato com o nosso encarregado de proteção de dados para exercer estes direitos.
        </p>
      </div>
    </div>
  );
}
