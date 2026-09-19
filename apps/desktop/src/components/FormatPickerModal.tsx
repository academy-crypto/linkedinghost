import { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  GitBranch,
  LayoutList,
  Mail,
  MessageSquare,
  Newspaper,
  UserCheck,
  X,
} from "lucide-react";
import Icon from "./Icon";
import { useAppStore } from "../lib/appState";
import { useToast } from "./ToastProvider";
import { mensagemDeErro } from "../lib/copy";
import { computeScheduledSlot } from "../lib/dates";
import type { StoryBankItem } from "@ghost/domain";

/** Os 7 formatos do Motor 1→7 */
interface Format {
  id: string;
  label: string;
  icon: typeof BookOpen;
  hookFamily: string;
  description: string;
  calendarFormat: string;
}

const FORMATS: Format[] = [
  {
    id: "narrative_post",
    label: "Post Narrativo",
    icon: BookOpen,
    hookFamily: "Situação-limite + tensão emocional",
    description: "Conta a história na primeira pessoa com hook de fricção real. 3 parágrafos curtos + CTA amarrado à lição.",
    calendarFormat: "Post narrativo",
  },
  {
    id: "data_post",
    label: "Post de Dados",
    icon: BarChart3,
    hookFamily: "Número + contradição inesperada",
    description: "Abre com o número mais surpreendente da história, segue com o contexto e termina com a implicação para o leitor.",
    calendarFormat: "Post de dados",
  },
  {
    id: "carousel",
    label: "Carrossel",
    icon: LayoutList,
    hookFamily: "Lista com progressão de valor",
    description: "Slide 1: promessa de transformação. Slides 2–7: cada etapa da história como aprendizagem. Último slide: CTA de conexão.",
    calendarFormat: "Carrossel",
  },
  {
    id: "article",
    label: "Artigo LinkedIn",
    icon: Newspaper,
    hookFamily: "Tese controversa + evidência pessoal",
    description: "Artigo longo (800–1500 palavras) com a história como âncora, desenvolvendo a tese com dados e implicações para o setor.",
    calendarFormat: "Artigo",
  },
  {
    id: "tier1_comment",
    label: "Comentário Tier 1",
    icon: MessageSquare,
    hookFamily: "Perspetiva complementar (sem 'excelente post')",
    description: "15–40 palavras. Entra no meio da conversa, referencia um detalhe concreto do post alvo e adiciona ângulo próprio.",
    calendarFormat: "Comentário",
  },
  {
    id: "newsletter",
    label: "Newsletter",
    icon: Mail,
    hookFamily: "Revelação interna + chamada à reflexão",
    description: "Formato longo para email. A história é o fio condutor — contexto expandido, bastidores e convite à resposta direta.",
    calendarFormat: "Newsletter",
  },
  {
    id: "mentoring_post",
    label: "Post de Mentoria",
    icon: UserCheck,
    hookFamily: "Conselho direto nascido da experiência",
    description: "Partilha a lição aprendida com o tom de quem viveu a situação. Foco na transferência de conhecimento aplicável.",
    calendarFormat: "Post de mentoria",
  },
];

interface FormatPickerModalProps {
  story: StoryBankItem;
  onClose: () => void;
}

/**
 * FormatPickerModal — Motor 1→7
 * Dado um item do Banco de Histórias, permite escolher quais dos 7 formatos
 * criar e adiciona-os diretamente como rascunhos no Calendário Editorial.
 */
export default function FormatPickerModal({ story, onClose }: FormatPickerModalProps) {
  const appState = useAppStore();
  const ws = appState.workspace;
  const toast = useToast();

  const [selected, setSelected] = useState<Set<string>>(new Set(["narrative_post"]));
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState(false);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleAddToCalendar = async () => {
    if (!ws || selected.size === 0) return;
    setAdding(true);
    try {
      const chosenFormats = FORMATS.filter((f) => selected.has(f.id));
      const today = new Date();

      // Cria um rascunho no calendário para cada formato selecionado
      // Os rascunhos são criados com datas escalonadas (hoje + N dias por formato)
      await Promise.all(
        chosenFormats.map(async (fmt, idx) => {
          const slot = computeScheduledSlot(today, idx + 1);

          await appState.store.upsertCalendarEntry({
            id: crypto.randomUUID(),
            workspaceId: ws.id,
            scheduledFor: slot.scheduledFor,
            weekKey: slot.weekKey,
            topic: `[${fmt.calendarFormat}] ${story.title} · ${fmt.hookFamily}`,
            status: "draft",
            contentItemId: null,
            publishedAt: null,
            publishError: null,
          });
        }),
      );

      setDone(true);
      toast.success(
        `${selected.size} formato${selected.size > 1 ? "s" : ""} adicionado${selected.size > 1 ? "s" : ""} ao Calendário!`,
      );

      setTimeout(() => {
        onClose();
        appState.setPage("calendar");
      }, 1200);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível adicionar ao Calendário. Tenta outra vez."));
    } finally {
      setAdding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="format-picker-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel */}
      <div className="relative w-full max-w-2xl rounded-2xl border border-outline-variant/60 bg-surface-container shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-outline-variant/30 bg-surface-container-low shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-primary/10 border border-primary/20">
                <Icon icon={GitBranch} size={20} className="text-primary" />
              </div>
              <div>
                <h2
                  id="format-picker-title"
                  className="font-serif font-bold text-on-surface text-base leading-tight"
                >
                  Motor 1→7
                </h2>
                <p className="font-mono text-[10px] text-outline uppercase tracking-widest mt-0.5">
                  Uma história · Sete formatos
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="shrink-0 p-1.5 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <Icon icon={X} size={16} />
            </button>
          </div>

          {/* Story anchor summary */}
          <div className="mt-4 p-3 rounded-xl bg-surface-container border border-outline-variant/30">
            <p className="font-mono text-[10px] uppercase tracking-widest text-outline mb-1">
              Âncora
            </p>
            <p className="font-sans text-sm font-semibold text-on-surface leading-tight truncate">
              {story.title}
            </p>
            <p className="font-sans text-xs text-on-surface-variant mt-0.5 line-clamp-1">
              {story.fact}
            </p>
          </div>
        </div>

        {/* Format grid — scrollable */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <p className="font-sans text-xs text-on-surface-variant mb-3">
            Seleciona os formatos que queres adicionar ao Calendário Editorial:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FORMATS.map((fmt) => {
              const isSelected = selected.has(fmt.id);
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => toggle(fmt.id)}
                  className={`group text-left p-4 rounded-xl border transition-all duration-150 ${
                    isSelected
                      ? "bg-primary/8 border-primary/40 shadow-[0_0_12px_rgba(204,120,92,0.08)]"
                      : "bg-surface-container-low border-outline-variant/40 hover:border-primary/25 hover:bg-primary/4"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`p-1.5 rounded-lg shrink-0 transition-colors ${isSelected ? "bg-primary/15" : "bg-surface-container-high"}`}>
                      <Icon
                        icon={fmt.icon}
                        size={15}
                        className={isSelected ? "text-primary" : "text-outline"}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-sans text-xs font-semibold ${isSelected ? "text-primary" : "text-on-surface"}`}>
                          {fmt.label}
                        </span>
                        {isSelected && (
                          <Icon icon={CheckCircle2} size={14} className="text-primary shrink-0" />
                        )}
                      </div>
                      <p className="font-mono text-[10px] text-outline mt-0.5 truncate">
                        Hook: {fmt.hookFamily}
                      </p>
                      <p className="font-sans text-[11px] text-on-surface-variant mt-1.5 leading-relaxed line-clamp-2">
                        {fmt.description}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 pb-6 pt-4 border-t border-outline-variant/30 bg-surface-container-low shrink-0">
          <div className="flex items-center justify-between gap-4">
            <p className="font-mono text-[10px] text-outline uppercase tracking-widest">
              {selected.size === 0
                ? "Nenhum formato selecionado"
                : `${selected.size} formato${selected.size > 1 ? "s" : ""} selecionado${selected.size > 1 ? "s" : ""}`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl font-sans text-xs font-medium text-on-surface-variant bg-surface-container-high border border-outline-variant/40 hover:bg-surface-container-highest transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleAddToCalendar()}
                disabled={selected.size === 0 || adding || done}
                className="flex items-center gap-2 px-4 py-2 rounded-xl font-sans text-xs font-semibold bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-50 transition-all duration-150 shadow-sm"
              >
                {done ? (
                  <>
                    <Icon icon={CheckCircle2} size={14} />
                    <span>Adicionado!</span>
                  </>
                ) : adding ? (
                  <span>A adicionar...</span>
                ) : (
                  <>
                    <Icon icon={CalendarPlus} size={14} />
                    <span>Adicionar ao Calendário</span>
                    <Icon icon={ArrowRight} size={13} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
