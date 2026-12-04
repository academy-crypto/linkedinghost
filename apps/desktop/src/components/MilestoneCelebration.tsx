import { Award, CheckCircle2, X } from "lucide-react";
import { useRetentionPreferencesStore } from "../stores/retentionPreferences";

export interface MilestoneCelebrationProps {
  workspaceId: string;
  milestoneKey: string;
  title: string;
  description: string;
  icon?: "check" | "award";
}

/**
 * Faixa sóbria de celebração de marcos editoriais (Editorial Instrument).
 * Persiste dispensa por workspace e utilizador em `retentionPreferences`.
 */
export default function MilestoneCelebration({
  workspaceId,
  milestoneKey,
  title,
  description,
  icon = "check",
}: MilestoneCelebrationProps) {
  const celebratedMap = useRetentionPreferencesStore((s) => s.celebratedMilestonesByWorkspace);
  const markMilestoneCelebrated = useRetentionPreferencesStore((s) => s.markMilestoneCelebrated);

  const celebrated = (celebratedMap[workspaceId] ?? []).includes(milestoneKey);
  if (celebrated) {
    return null;
  }

  const BadgeIcon = icon === "award" ? Award : CheckCircle2;

  return (
    <section
      aria-label={title}
      data-testid={`milestone-celebration-${milestoneKey}`}
      className="flex items-center justify-between gap-3 rounded-md border border-success/30 bg-success/10 px-4 py-3 transition-colors duration-150 motion-reduce:transition-none"
    >
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <BadgeIcon className="mt-0.5 h-4 w-4 shrink-0 text-success sm:mt-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-serif text-sm font-medium text-on-surface">{title}</p>
          <p className="font-sans text-xs text-on-surface-variant">{description}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => markMilestoneCelebrated(workspaceId, milestoneKey)}
        aria-label={`Dispensar aviso: ${title}`}
        className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md border border-success/30 bg-surface-container text-on-surface-variant transition-colors hover:text-on-surface motion-reduce:transition-none"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </section>
  );
}
