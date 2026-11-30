import type { KeyboardEvent } from "react";
import type { PlatformId } from "@ghost/publishers";
import { AlertTriangle, Check } from "lucide-react";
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
  baseGateBlocked: boolean;
  platformGateBlocked: Partial<Record<PlatformId, boolean>>;
}

const ALL_TABS: ComposerTab[] = ["base", ...COMPOSER_PLATFORMS];

export function PlatformTabs({
  activeTab,
  onSelectTab,
  enabledPlatforms,
  onTogglePlatform,
  baseText,
  overrides,
  baseGateBlocked,
  platformGateBlocked,
}: PlatformTabsProps) {
  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentTab: ComposerTab) => {
    const idx = ALL_TABS.indexOf(currentTab);
    if (idx === -1) return;

    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % ALL_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + ALL_TABS.length) % ALL_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = ALL_TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = ALL_TABS[nextIdx]!;
      onSelectTab(targetTab);
      document.getElementById(`composer-tab-${targetTab}`)?.focus();
    }
  };

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-labelledby="composer-destinations-label"
        className="flex flex-wrap items-center gap-2"
      >
        <span id="composer-destinations-label" className="text-xs font-medium text-on-surface-variant">
          Destinos ativos:
        </span>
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
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                checked
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span
                className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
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
        className="flex flex-wrap items-center gap-1.5 border-b border-outline-variant pb-2.5"
      >
        <button
          id="composer-tab-base"
          type="button"
          role="tab"
          aria-selected={activeTab === "base"}
          aria-controls="composer-editor-tabpanel"
          aria-description={baseGateBlocked ? "Rascunho base bloqueado pelo Gate" : undefined}
          tabIndex={activeTab === "base" ? 0 : -1}
          data-gate-blocked={baseGateBlocked ? "true" : "false"}
          onClick={() => onSelectTab("base")}
          onKeyDown={(e) => handleTabKeyDown(e, "base")}
          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
            activeTab === "base"
              ? "border-primary bg-surface-container-low text-primary"
              : baseGateBlocked
                ? "border-error/40 bg-error/5 text-error"
                : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
          }`}
        >
          <span>Base</span>
          {baseGateBlocked && (
            <span
              title="Rascunho base bloqueado pelo Gate"
              className="inline-flex items-center gap-1 rounded border border-error/30 bg-error/10 px-1.5 py-0.5 font-mono text-xs text-error"
            >
              <Icon icon={AlertTriangle} size={10} />
              <span>Gate</span>
            </span>
          )}
        </button>

        {COMPOSER_PLATFORMS.map((platform) => {
          const spec = PLATFORM_SPECS[platform];
          const text = overrides[platform] ?? baseText;
          const hasOverride = overrides[platform] !== undefined;
          const metrics = measurePlatformLength(platform, text);
          const isSelected = activeTab === platform;
          const isTarget = enabledPlatforms.includes(platform);
          const isGateBlocked = Boolean(platformGateBlocked[platform]);

          return (
            <button
              id={`composer-tab-${platform}`}
              key={platform}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls="composer-editor-tabpanel"
              tabIndex={isSelected ? 0 : -1}
              data-gate-blocked={isGateBlocked ? "true" : "false"}
              aria-label={`${spec.label} (${metrics.current}/${metrics.max})${
                hasOverride ? " · Adaptado" : ""
              }${isGateBlocked ? " · Gate bloqueado" : ""}${!isTarget ? " · Inativo" : ""}`}
              onClick={() => onSelectTab(platform)}
              onKeyDown={(e) => handleTabKeyDown(e, platform)}
              className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                isSelected
                  ? isGateBlocked
                    ? "border-error bg-surface-container-low text-error"
                    : "border-primary bg-surface-container-low text-primary"
                  : isGateBlocked
                    ? "border-error/40 bg-error/5 text-error hover:bg-error/10"
                    : isTarget
                      ? "border-transparent text-on-surface hover:bg-surface-container-low"
                      : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
              }`}
            >
              <span>{spec.label}</span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  metrics.overLimit ? "font-semibold text-error" : "text-on-surface-variant"
                }`}
              >
                {metrics.current}/{metrics.max}
              </span>
              {hasOverride && (
                <span className="rounded bg-surface-container-low px-1.5 py-0.5 text-xs text-on-surface-variant">
                  Adaptado
                </span>
              )}
              {isGateBlocked && (
                <span
                  title={`Gate bloqueado em ${spec.label}`}
                  className="inline-flex items-center gap-1 rounded border border-error/30 bg-error/10 px-1.5 py-0.5 font-mono text-xs text-error"
                >
                  <Icon icon={AlertTriangle} size={10} />
                  <span>Bloqueado</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
