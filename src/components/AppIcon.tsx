import { Globe } from "lucide-react";

export function AppIcon({ size }: { size: number }) {
  return (
    <span aria-hidden="true" data-app-icon=""
      className="grid shrink-0 place-items-center bg-ink/[0.06] text-ink-secondary shadow-[inset_0_0_0_0.5px_var(--settings-edge)]"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.25) }}>
      <Globe size={Math.max(10, Math.round(size * 0.6))} />
    </span>
  );
}
