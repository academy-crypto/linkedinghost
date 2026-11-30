import type { StoryCategory } from "@ghost/domain";

export type ConciergeMode = "ghostwriting" | "strategy" | "audit";

export const STORY_CATEGORY_META: Record<
  StoryCategory,
  { label: string; badgeClass: string }
> = {
  win: {
    label: "Resultado",
    badgeClass: "bg-success/15 text-success border-success/30",
  },
  learning: {
    label: "Aprendizagem",
    badgeClass: "bg-primary/10 text-primary border-primary/25",
  },
  decision: {
    label: "Decisão",
    badgeClass: "bg-secondary/10 text-secondary border-secondary/25",
  },
  team: {
    label: "Equipa",
    badgeClass: "bg-surface-container text-on-surface border-outline-variant",
  },
  failure: {
    label: "Erro / Lição",
    badgeClass: "bg-warning/15 text-on-surface border-warning/40",
  },
  vision: {
    label: "Visão",
    badgeClass: "bg-surface-container text-on-surface-variant border-outline-variant",
  },
  brand: {
    label: "Marca",
    badgeClass: "bg-primary/10 text-primary border-primary/25",
  },
};

export function getStoryCategoryMeta(category?: StoryCategory): {
  label: string;
  badgeClass: string;
} {
  if (!category) return STORY_CATEGORY_META.learning;
  return STORY_CATEGORY_META[category] ?? STORY_CATEGORY_META.learning;
}

export function formatStoryOptionLabel(title: string, maxLen = 36): string {
  const clean = title.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}…`;
}
