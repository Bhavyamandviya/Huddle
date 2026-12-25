import Link from "next/link";
import { Logo } from "@/components/logo";

export default function BoardNotFound() {
  return (
    <main className="grid-bg grid flex-1 place-items-center px-6 py-16">
      <div className="max-w-sm text-center">
        <div className="flex justify-center">
          <Logo />
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">This board doesn&apos;t exist</h1>
        <p className="mt-2 text-sm text-muted">The link may be mistyped, or the board was removed.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/" className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-bg transition hover:brightness-110">
            See all boards
          </Link>
          <Link
            href="/b/checkout-v2"
            className="rounded-lg border border-line-strong px-4 py-2.5 text-sm transition hover:border-accent/60"
          >
            Open the team board
          </Link>
        </div>
      </div>
    </main>
  );
}
