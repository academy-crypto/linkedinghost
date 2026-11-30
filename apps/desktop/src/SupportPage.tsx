import { useState } from "react";
import { getSupabaseClient } from "./lib/authService";
import { useAppStore } from "./lib/appState";
import { buildSupportMailto, SUPPORT_CONTACT_EMAIL } from "./lib/supportMailto";
import { Button, Card, PageHeader } from "./components/ui";

/**
 * Página de Suporte / Demonstração
 *
 * Formulário para pedidos de demonstração e suporte, e contacto comercial direto.
 * Com sessão, o pedido é registado na app (edge function `submit-support`).
 * Sem sessão, o visitante preenche o mesmo formulário e a app abre o e-mail
 * com o pedido pronto a enviar: ninguém fica diante de um formulário bloqueado.
 */
type FormData = {
  name: string;
  email: string;
  type: "demo" | "suporte";
  message: string;
};

const INPUT_CLASS =
  "w-full h-[44px] rounded-sm border border-outline-variant bg-surface px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none";

export default function SupportPage({ onGoToLogin }: { onGoToLogin?: () => void }) {
  const user = useAppStore((s) => s.user);
  const [form, setForm] = useState<FormData>({
    name: user?.name ?? "",
    email: user?.email ?? "",
    type: "demo",
    message: "",
  });
  const [submitted, setSubmitted] = useState(false);
  const [mailtoHref, setMailtoHref] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const supabase = getSupabaseClient();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;

      // Visitante (ou app sem cloud): abre o e-mail com o pedido preenchido.
      if (!supabase || !session) {
        const email = (user?.email || form.email).trim();
        const href = buildSupportMailto({ ...form, email });
        setMailtoHref(href);
        window.location.href = href;
        return;
      }

      const response = await supabase.functions.invoke("submit-support", {
        body: {
          name: form.name.trim(),
          type: form.type,
          message: form.message.trim(),
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (response.error) {
        throw new Error(response.error.message || "Erro ao submeter pedido.");
      }

      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro inesperado ao submeter pedido.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (mailtoHref) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <PageHeader
          title="Falta só enviar o e-mail"
          subtitle="Abrimos o seu cliente de e-mail com o pedido já preenchido."
        />
        <Card className="space-y-4">
          <p className="text-sm text-on-surface-variant leading-relaxed">
            Carregue em enviar no e-mail que se abriu. O pedido só chega à equipa depois disso.
            Se nada se abriu, use o botão abaixo ou escreva para{" "}
            <a
              href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
              className="text-primary underline underline-offset-2 hover:text-primary-active"
            >
              {SUPPORT_CONTACT_EMAIL}
            </a>
            .
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={mailtoHref}
              data-testid="support-mailto-retry"
              className="inline-flex min-h-[44px] items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-active"
            >
              Abrir e-mail novamente
            </a>
            <Button type="button" variant="outline" size="md" onClick={() => setMailtoHref(null)}>
              Editar pedido
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <PageHeader
          title="Pedido registado"
          subtitle="Recebemos o seu contacto. Responderemos no prazo máximo de 24 horas úteis."
        />
        <Card className="space-y-4">
          <p className="text-sm text-on-surface-variant leading-relaxed">
            A nossa equipa recebeu o seu pedido associado à conta{" "}
            <span className="font-mono text-on-surface">{user?.email}</span>.
          </p>
          <div>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                setSubmitted(false);
                setForm({ name: user?.name ?? "", email: user?.email ?? "", type: "demo", message: "" });
              }}
            >
              Novo pedido
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader
        title={form.type === "demo" ? "Solicitar Demonstração" : "Suporte"}
        subtitle="Fale diretamente com a equipa do Ghost Profile para demonstrações, planos ou apoio técnico."
      />

      {error && (
        <div
          role="alert"
          className="rounded-md border border-error/30 bg-error/10 p-4 text-sm text-error"
        >
          {error}
        </div>
      )}

      {!user && (
        <div
          role="status"
          className="rounded-md border border-outline-variant bg-surface-container-low p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <p className="text-sm text-on-surface-variant">
            Não precisa de conta para pedir uma demonstração: preencha o formulário e abrimos o seu e-mail com o pedido pronto a enviar. Já tem conta? Entre para registar o pedido diretamente na aplicação.
          </p>
          {onGoToLogin && (
            <Button type="button" variant="outline" size="sm" onClick={onGoToLogin} className="shrink-0">
              Entrar
            </Button>
          )}
        </div>
      )}

      <Card>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="support-name"
              className="block text-xs font-medium text-on-surface mb-1.5"
            >
              Nome completo
            </label>
            <input
              id="support-name"
              type="text"
              required
              disabled={submitting}
              className={INPUT_CLASS}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          {user ? (
            <div>
              <label
                htmlFor="support-account-email"
                className="block text-xs font-medium text-on-surface mb-1.5"
              >
                E-mail da conta (associado ao pedido)
              </label>
              <input
                id="support-account-email"
                type="email"
                readOnly
                disabled
                aria-readonly="true"
                value={user.email}
                className="w-full h-[44px] rounded-sm border border-outline-variant bg-surface-container-low px-3 font-mono text-xs text-on-surface-variant"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="support-email"
                className="block text-xs font-medium text-on-surface mb-1.5"
              >
                E-mail para resposta
              </label>
              <input
                id="support-email"
                type="email"
                required
                autoComplete="email"
                disabled={submitting}
                className={INPUT_CLASS}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          )}

          <div>
            <label
              htmlFor="support-type"
              className="block text-xs font-medium text-on-surface mb-1.5"
            >
              Tipo de pedido
            </label>
            <select
              id="support-type"
              disabled={submitting}
              className={INPUT_CLASS}
              value={form.type}
              onChange={(e) =>
                setForm({
                  ...form,
                  type: e.target.value as "demo" | "suporte",
                })
              }
            >
              <option value="demo">Solicitar Demonstração</option>
              <option value="suporte">Suporte Técnico</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="support-message"
              className="block text-xs font-medium text-on-surface mb-1.5"
            >
              Mensagem
            </label>
            <textarea
              id="support-message"
              required
              rows={5}
              disabled={submitting}
              className="w-full rounded-sm border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
            />
          </div>

          <div className="pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={submitting}
            >
              {submitting
                ? "A enviar..."
                : form.type === "demo"
                  ? "Solicitar Demonstração"
                  : "Enviar Pedido"}
            </Button>
          </div>
        </form>
      </Card>

      <div className="rounded-md border border-outline-variant bg-surface-container-low p-4">
        <p className="text-sm text-on-surface-variant">
          <strong className="font-semibold text-on-surface">Contacto direto:</strong>{" "}
          Também pode escrever diretamente para{" "}
          <a
            href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
            className="text-primary underline underline-offset-2 hover:text-primary-active"
          >
            {SUPPORT_CONTACT_EMAIL}
          </a>
          .
        </p>
      </div>
    </div>
  );
}
