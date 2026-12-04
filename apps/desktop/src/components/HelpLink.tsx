import { HelpCircle } from "lucide-react";
import { useAppStore } from "../lib/appState";
import Icon from "./Icon";

export interface HelpLinkProps {
  moduleId: string;
  label?: string;
  className?: string;
}

export function HelpLink({
  moduleId,
  label = "Como funciona",
  className = "",
}: HelpLinkProps) {
  const setSupportTargetContext = useAppStore((s) => s.setSupportTargetContext);
  const setPage = useAppStore((s) => s.setPage);

  return (
    <button
      type="button"
      onClick={() => {
        setSupportTargetContext({ tab: "manual", moduleId });
        setPage("suporte");
      }}
      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium text-on-surface-variant hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 cursor-pointer transition-colors ${className}`}
    >
      <Icon icon={HelpCircle} size={14} />
      <span>{label}</span>
    </button>
  );
}
