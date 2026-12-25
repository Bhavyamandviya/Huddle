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

async function BoardRoute({ params }: { params: PageProps<"/b/[id]">["params"] }) {
  const { id } = await params;
  const { rowCount } = await pool.query("SELECT 1 FROM boards WHERE id = $1", [id]);
  if (!rowCount) notFound();
  return <BoardApp boardId={id} />;
}
