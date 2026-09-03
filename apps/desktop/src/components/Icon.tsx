import type { LucideIcon } from "lucide-react";

interface IconProps {
  icon: LucideIcon;
  size?: number;
  className?: string;
  [key: string]: unknown;
}

export default function Icon({ icon: IconComp, size = 16, className, ...rest }: IconProps) {
  return (
    <IconComp size={size} strokeWidth={1.5} aria-hidden="true" className={className} {...rest} />
  );
}
