import Link from "next/link";

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="Huddle home">
      <span
        className={`relative grid place-items-center rounded-lg bg-accent/10 ring-1 ring-accent/30 ${small ? "size-7" : "size-8"}`}
      >
        <span className="absolute left-[7px] top-[8px] size-2 rounded-full bg-accent" />
        <span className="absolute right-[7px] top-[8px] size-2 rounded-full bg-violet" />
        <span className="absolute bottom-[7px] h-1.5 w-3.5 rounded-full bg-ink/70" />
      </span>
      <span className={`font-semibold tracking-tight ${small ? "text-sm" : "text-base"}`}>Huddle</span>
    </Link>
  );
}
