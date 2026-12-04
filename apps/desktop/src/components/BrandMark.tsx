interface BrandMarkProps {
  variant?: "persuade" | "operate";
  size?: "sm" | "md" | "lg";
  compact?: boolean;
  subtitle?: string;
  showWordmark?: boolean;
}

export default function BrandMark({
  variant = "operate",
  size = "md",
  compact = false,
  subtitle,
  showWordmark = true,
}: BrandMarkProps) {
  if (variant === "persuade") {
    return (
      <span className="inline-flex items-center gap-2.5 min-w-0">
        <i aria-hidden="true">G</i>
        {showWordmark && (
          <span className="font-serif font-semibold tracking-tight truncate">
            Ghost Profile
          </span>
        )}
      </span>
    );
  }

  const boxSize =
    size === "lg"
      ? "h-14 w-14 rounded-xl text-2xl"
      : size === "sm"
        ? "h-8 w-8 rounded-lg text-sm"
        : "h-9 w-9 rounded-md text-base";

  return (
    <div className={`inline-flex items-center ${compact ? "gap-2" : "gap-3"} min-w-0`}>
      <span
        aria-hidden="true"
        className={`${boxSize} inline-flex items-center justify-center shrink-0 bg-primary text-primary-foreground font-serif italic font-semibold shadow-sm border border-primary/20 select-none`}
      >
        G
      </span>
      {showWordmark && (
        <div className="flex flex-col min-w-0 text-left">
          <span
            className={`font-serif font-bold tracking-tight truncate ${
              size === "lg"
                ? "text-3xl text-on-surface leading-none"
                : size === "sm"
                  ? "text-sm text-primary leading-tight"
                  : "text-base text-primary leading-tight"
            }`}
          >
            Ghost Profile
          </span>
          {subtitle && (
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant truncate">
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
