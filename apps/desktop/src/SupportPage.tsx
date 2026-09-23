import { useState } from "react";
import { getSupabaseClient } from "./lib/authService";

/**
 * Página de Suporte / Demonstração
 *
 * Formulário para pedidos de demonstração e suporte.
 */
type FormData = {
  name: string;
  email: string;
  type: "demo" | "suporte";
  message: string;
};

export default function SupportPage() {
  const [form, setForm] = useState<FormData>({
    name: "",
    email: "",
    type: "demo",
    message: "",
  });
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const supabase = getSupabaseClient();
      if (!supabase) {
        setError("Sem ligação à cloud. Tente novamente mais tarde.");
        return;
      }

      // 1. Obter token da sessão
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setError("Sessão não encontrada. Faça login novamente.");
        return;
      }

      // 2. Submeter pedido à Edge Function
      const response = await supabase.functions.invoke("submit-support", {
        body: {
          name: form.name,
          type: form.type,
          message: form.message,
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (response.error) {
        throw new Error(response.error.message || "Erro ao submeter pedido");
      }

      // 3. Sucesso
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro inesperado ao submeter pedido"
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-serif font-bold text-on-surface mb-4">
          Obrigado pelo seu contacto
        </h1>
        <p className="text-corpo">
          Recebemos o seu pedido. Entraremos em contacto em até 24 horas.
        </p>
        <button
          className="btn mt-6"
          onClick={() => {
            setSubmitted(false);
            setForm({ name: "", email: "", type: "demo", message: "" });
          }}
        >
          Novo pedido
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-serif font-bold text-on-surface mb-6">
        {form.type === "demo" ? "Solicitar Demonstração" : "Suporte"}
      </h1>
      {error && (
        <div className="p-4 rounded-lg bg-red-500/10 text-red-500 mb-6">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label
            htmlFor="name"
            className="block text-sm font-medium text-on-surface mb-2"
          >
            Nome completo
          </label>
          <input
            id="name"
            type="text"
            required
            className="input w-full"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-on-surface mb-2"
          >
            Endereço de e-mail
          </label>
          <input
            id="email"
            type="email"
            required
            className="input w-full"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </div>
        <div>
          <label
            htmlFor="type"
            className="block text-sm font-medium text-on-surface mb-2"
          >
            Tipo de pedido
          </label>
          <select
            id="type"
            className="input w-full"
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
            htmlFor="message"
            className="block text-sm font-medium text-on-surface mb-2"
          >
            Mensagem
          </label>
          <textarea
            id="message"
            required
            rows={5}
            className="input w-full"
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
          />
        </div>
        <button
          type="submit"
          className="btn"
          disabled={submitting}
        >
          {submitting
            ? "A enviar..."
            : form.type === "demo"
              ? "Solicitar Demonstração"
              : "Enviar Pedido"}
        </button>
      </form>
      <div className="mt-8 p-4 rounded-lg bg-surface-container">
        <p className="text-sm text-corpo">
          <strong>Nota:</strong> Também pode contactar directamente por{" "}
          <a
            href="mailto:comercial@ghostprofile@gmail.com"
            className="text-primary"
          >
            comercial@ghostprofile@gmail.com
          </a>
          .
        </p>
      </div>
    </div>
  );
}
