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
        <i aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M18.5 5.5A8 8 0 1 0 19.5 15H13.5V11.8H21V19"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="17.5" cy="6.5" r="1.5" fill="currentColor" />
          </svg>
        </i>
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
      ? "h-14 w-14 rounded-xl"
      : size === "sm"
        ? "h-8 w-8 rounded-lg"
        : "h-9 w-9 rounded-md";
  const iconSize = size === "lg" ? 26 : size === "sm" ? 15 : 17;

  return (
    <div className={`inline-flex items-center ${compact ? "gap-2" : "gap-3"} min-w-0`}>
      <span
        aria-hidden="true"
        className={`${boxSize} inline-flex items-center justify-center shrink-0 bg-primary text-primary-foreground border border-primary/20 select-none`}
      >
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M18.5 5.5A8 8 0 1 0 19.5 15H13.5V11.8H21V19"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="17.5" cy="6.5" r="1.5" fill="currentColor" />
        </svg>
      </span>
      {showWordmark && (
        <div className="flex flex-col min-w-0 text-left">
          <span
            className={`font-serif font-medium tracking-tight truncate ${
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
