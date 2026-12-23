export const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

export function Avatar({ name, color, title, you }: { name: string; color: string; title?: string; you?: boolean }) {
  return (
    <span
      title={title ?? name}
      className={`grid size-7 place-items-center rounded-full border-2 border-panel text-[10px] font-semibold text-bg ${you ? "ring-1 ring-ink/50" : ""}`}
      style={{ background: color }}
    >
      {initials(name)}
    </span>
  );
}

/** Huddle AI's mark: a small spark. */
export function AiMark({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <path
        d="M8 1.5l1.6 4.2 4.4 1.3-4.4 1.3L8 12.5 6.4 8.3 2 7l4.4-1.3zM12.5 11l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"
        fill={dark ? "#07090c" : "#57ebd7"}
      />
    </svg>
  );
}

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${new Date(iso).toISOString().slice(0, 10)} UTC`;
}
