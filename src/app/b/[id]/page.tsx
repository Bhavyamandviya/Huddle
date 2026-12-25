import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BoardApp } from "@/components/board/board-app";
import { pool } from "@/lib/db";

export default function BoardPage({ params }: PageProps<"/b/[id]">) {
  return (
    <Suspense fallback={<div className="shimmer m-6 h-[70vh] rounded-xl" />}>
      <BoardRoute params={params} />
    </Suspense>
  );
}

/** True only when the database says so in time. If it's slow or down, show the board anyway:
 *  the realtime server does its own check and reports an unknown board. */
async function isMissing(id: string) {
  const lookup = pool.query("SELECT 1 FROM boards WHERE id = $1", [id]).then(
    (r) => !r.rowCount,
    (e) => {
      console.error("board lookup failed:", e.message);
      return false;
    },
  );
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), 1500);
  });
  return Promise.race([lookup, timeout]).finally(() => clearTimeout(timer));
}

async function BoardRoute({ params }: { params: PageProps<"/b/[id]">["params"] }) {
  const { id } = await params;
  if (await isMissing(id)) notFound();
  return <BoardApp boardId={id} />;
}
