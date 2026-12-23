import { Suspense } from "react";
import { BoardApp } from "@/components/board/board-app";

export default function BoardPage({ params }: PageProps<"/b/[id]">) {
  return (
    <Suspense fallback={<div className="shimmer m-6 h-[70vh] rounded-xl" />}>
      <BoardRoute params={params} />
    </Suspense>
  );
}

async function BoardRoute({ params }: { params: PageProps<"/b/[id]">["params"] }) {
  const { id } = await params;
  return <BoardApp boardId={id} />;
}
