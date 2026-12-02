import { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  LayoutList,
  Mail,
  MessageSquare,
  Newspaper,
  UserCheck,
} from "lucide-react";
import Icon from "./Icon";
import ModalDialog from "./ModalDialog";
import { useAppStore } from "../lib/appState";
import { useToast } from "./ToastProvider";
import { mensagemDeErro } from "../lib/copy";
import { computeScheduledSlot } from "../lib/dates";
import { applyRedactionRules, type StoryBankItem } from "@ghost/domain";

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
    hookFamily: "Situação-limite + tensão",
    description: "Conta a história na primeira pessoa com abertura direta. 3 parágrafos curtos e fecho ligado à lição.",
    calendarFormat: "Post narrativo",
  },
  {
    id: "data_post",
    label: "Post de Dados",
    icon: BarChart3,
    hookFamily: "Número + contraste inesperado",
    description: "Abre com o número mais relevante da história, dá contexto e explica a implicação prática.",
    calendarFormat: "Post de dados",
  },
  {
    id: "carousel",
    label: "Carrossel",
    icon: LayoutList,
    hookFamily: "Lista com progressão de valor",
    description: "Desdobra cada etapa da história em diapositivos claros e termina com convite à discussão.",
    calendarFormat: "Carrossel",
  },
  {
    id: "article",
    label: "Artigo LinkedIn",
    icon: Newspaper,
    hookFamily: "Tese + evidência pessoal",
    description: "Artigo estruturado usando a história como âncora para uma tese mais profunda do setor.",
    calendarFormat: "Artigo",
  },
  {
    id: "tier1_comment",
    label: "Comentário Tier 1",
    icon: MessageSquare,
    hookFamily: "Perspetiva complementar",
    description: "Comentário curto e substantivo que acrescenta um ângulo próprio à conversa.",
    calendarFormat: "Comentário",
  },
  {
    id: "newsletter",
    label: "Newsletter",
    icon: Mail,
    hookFamily: "Bastidores + reflexão",
    description: "Formato longo para subscritores com contexto alargado e resposta direta.",
    calendarFormat: "Newsletter",
  },
  {
    id: "mentoring_post",
    label: "Post de Mentoria",
    icon: UserCheck,
    hookFamily: "Conselho nascido da prática",
    description: "Partilha uma aprendizagem direta e acionável para pares e líderes em crescimento.",
    calendarFormat: "Post de mentoria",
  },
];

interface FormatPickerModalProps {
  story: StoryBankItem;
  onClose: () => void;
  onUsed?: () => void;
}

/**
 * FormatPickerModal — Motor 1→7
 * Cria espaços planeados no Calendário Editorial para cada formato selecionado,
 * aplicando regras de redação NDA ao título quando configuradas.
 */
export default function FormatPickerModal({ story, onClose, onUsed }: FormatPickerModalProps) {
  const appState = useAppStore();
  const ws = appState.workspace;
  const toast = useToast();

  const [selected, setSelected] = useState<Set<string>>(new Set(["narrative_post"]));
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState(false);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddToCalendar = async () => {
    if (!ws || selected.size === 0) return;
    setAdding(true);
    try {
      const chosenFormats = FORMATS.filter((f) => selected.has(f.id));
      const today = new Date();
      const rules = await appState.store.listRedactionRules(ws.id);
      const safeTitle = applyRedactionRules(story.title, rules);

      await Promise.all(
        chosenFormats.map(async (fmt, idx) => {
          const slot = computeScheduledSlot(today, idx + 1);
          const topic = `[${fmt.calendarFormat}] ${safeTitle} · ${fmt.hookFamily}`.slice(0, 300);

          await appState.store.upsertCalendarEntry({
            id: crypto.randomUUID(),
            workspaceId: ws.id,
            scheduledFor: slot.scheduledFor,
            weekKey: slot.weekKey,
            topic,
            status: "draft",
            contentItemId: null,
            publishedAt: null,
            publishError: null,
          });
        }),
      );

      await appState.store.registerStoryUse(story.id);
      onUsed?.();
      setDone(true);
      toast.success(
        `${selected.size} formato${selected.size > 1 ? "s" : ""} planeado${selected.size > 1 ? "s" : ""} no Calendário Editorial.`,
      );

      setTimeout(() => {
        onClose();
        appState.setPage("calendar");
      }, 600);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível planear os formatos no Calendário."));
    } finally {
      setAdding(false);
    }
  };

  return (
    <ModalDialog
      open={true}
      title="Planear formatos no Calendário (1→7)"
      subtitle={`Cria entradas prontas para redação a partir de "${story.title}".`}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="border-b border-outline-variant/40 pb-3">
          <p className="font-sans text-xs font-semibold text-on-surface leading-tight truncate">
            {story.title}
          </p>
          <p className="font-sans text-xs text-on-surface-variant mt-0.5 line-clamp-1">
            {story.fact}
          </p>
        </div>

        <div>
          <p className="font-sans text-xs text-on-surface-variant mb-2.5">
            Escolhe os formatos para agendar como temas no Calendário Editorial:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FORMATS.map((fmt) => {
              const isSelected = selected.has(fmt.id);
              return (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggle(fmt.id)}
                  className={`group text-left p-3.5 rounded-md border transition-colors ${
                    isSelected
                      ? "bg-primary/10 border-primary/50"
                      : "bg-surface border-outline-variant hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-1.5 rounded bg-surface-container-low shrink-0">
                      <Icon
                        icon={fmt.icon}
                        size={15}
                        className={isSelected ? "text-primary" : "text-on-surface-variant"}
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
                      <p className="font-mono text-[11px] text-on-surface-variant mt-0.5 truncate">
                        {fmt.hookFamily}
                      </p>
                      <p className="font-sans text-xs text-on-surface-variant mt-1 leading-relaxed line-clamp-2">
                        {fmt.description}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/40 pt-4">
          <p className="font-mono text-xs text-on-surface-variant">
            {selected.size === 0
              ? "Nenhum formato selecionado"
              : `${selected.size} formato${selected.size > 1 ? "s" : ""} selecionado${selected.size > 1 ? "s" : ""}`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] px-4 py-1.5 rounded-md font-sans text-xs font-medium text-on-surface-variant border border-outline-variant hover:text-on-surface transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleAddToCalendar()}
              disabled={selected.size === 0 || adding || done}
              className="inline-flex min-h-[36px] items-center gap-1.5 px-4 py-1.5 rounded-md font-sans text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary-active disabled:opacity-50 transition-colors"
            >
              {done ? (
                <>
                  <Icon icon={CheckCircle2} size={14} />
                  <span>Planeado!</span>
                </>
              ) : adding ? (
                <span>A planear...</span>
              ) : (
                <>
                  <Icon icon={CalendarPlus} size={14} />
                  <span>Planear no Calendário</span>
                  <Icon icon={ArrowRight} size={13} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
