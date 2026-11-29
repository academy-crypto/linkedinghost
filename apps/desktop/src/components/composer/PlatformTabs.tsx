import type { PlatformId } from "@ghost/publishers";
import { Check } from "lucide-react";
import Icon from "../Icon";
import {
  COMPOSER_PLATFORMS,
  PLATFORM_SPECS,
  measurePlatformLength,
  type ComposerTab,
} from "./types";

interface PlatformTabsProps {
  activeTab: ComposerTab;
  onSelectTab: (tab: ComposerTab) => void;
  enabledPlatforms: PlatformId[];
  onTogglePlatform: (platform: PlatformId) => void;
  baseText: string;
  overrides: Partial<Record<PlatformId, string>>;
}

export function PlatformTabs({
  activeTab,
  onSelectTab,
  enabledPlatforms,
  onTogglePlatform,
  baseText,
  overrides,
}: PlatformTabsProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-on-surface-variant">Destinos ativos:</span>
        {COMPOSER_PLATFORMS.map((platform) => {
          const checked = enabledPlatforms.includes(platform);
          const spec = PLATFORM_SPECS[platform];
          return (
            <button
              key={platform}
              type="button"
              role="switch"
              aria-checked={checked}
              onClick={() => onTogglePlatform(platform)}
              className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors ${
                checked
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span
                className={`flex h-3.5 w-3.5 items-center justify-center rounded-xs border ${
                  checked
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-outline-variant bg-surface"
                }`}
                aria-hidden="true"
              >
                {checked && <Icon icon={Check} size={10} />}
              </span>
              <span>{spec.label}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tablist"
        aria-label="Separadores de edição por plataforma"
        className="flex flex-wrap items-center gap-1 border-b border-outline-variant pb-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "base"}
          onClick={() => onSelectTab("base")}
          className={`rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors ${
            activeTab === "base"
              ? "border-primary bg-surface-container text-primary"
              : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
          }`}
        >
          Base
        </button>

        {COMPOSER_PLATFORMS.map((platform) => {
          const spec = PLATFORM_SPECS[platform];
          const text = overrides[platform] ?? baseText;
          const hasOverride = overrides[platform] !== undefined;
          const metrics = measurePlatformLength(platform, text);
          const isSelected = activeTab === platform;
          const isTarget = enabledPlatforms.includes(platform);

          return (
            <button
              key={platform}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-label={`${spec.label} (${metrics.current}/${metrics.max})`}
              onClick={() => onSelectTab(platform)}
              className={`inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors ${
                isSelected
                  ? "border-primary bg-surface-container text-primary"
                  : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
              } ${!isTarget && !isSelected ? "opacity-75" : ""}`}
            >
              <span>{spec.label}</span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  metrics.overLimit ? "text-error font-semibold" : "text-outline"
                }`}
              >
                {metrics.current}/{metrics.max}
              </span>
              {hasOverride && (
                <span className="rounded-xs bg-surface-container-low px-1.5 py-0.5 text-xs text-on-surface-variant">
                  Adaptado
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
