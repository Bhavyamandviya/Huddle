"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { pool } from "@/lib/db";

export async function createBoard(form: FormData) {
  const name = String(form.get("name") ?? "").trim().slice(0, 80) || "Untitled board";
  const id = randomUUID().replace(/-/g, "").slice(0, 10);
  await pool.query("INSERT INTO boards (id, name) VALUES ($1, $2)", [id, name]);
  await pool.query(
    `INSERT INTO cards (id, board_id, col, position, title, body, updated_by)
     VALUES ($1, $2, 'draft', 1, 'Your first spec', $3, 'Huddle')`,
    [
      randomUUID().replace(/-/g, "").slice(0, 12),
      id,
      "Describe what users can do and the limits that apply. Then ask Huddle AI to draft acceptance criteria, or mention @ai in a comment.",
    ],
  );
  redirect(`/b/${id}`);
}
