"use server";

import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { requireUserId } from "@/lib/auth/session";
import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { v4 as uuidv4 } from "uuid";

export async function saveDocument(
  content: string,
  title: string = "Untitled",
  id?: string,
) {
  const userId = await requireUserId();
  const docId = id || uuidv4();

  if (id) {
    const existing = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.user_id, userId)));
    if (!existing[0]) {
      await db.insert(documents).values({
        id: docId,
        user_id: userId,
        title,
        content,
        lastModified: new Date(),
      });
    } else {
      await db
        .update(documents)
        .set({ content, title, lastModified: new Date() })
        .where(and(eq(documents.id, id), eq(documents.user_id, userId)));
    }
  } else {
    await db.insert(documents).values({
      id: docId,
      user_id: userId,
      title,
      content,
      lastModified: new Date(),
    });
  }

  revalidatePath("/");
  return { id: docId, success: true };
}

export async function getDocuments() {
  const userId = await requireUserId();
  return await db
    .select()
    .from(documents)
    .where(eq(documents.user_id, userId))
    .orderBy(desc(documents.lastModified));
}

export async function getDocument(id: string) {
  const userId = await requireUserId();
  const result = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.user_id, userId)));
  return result[0];
}

export async function deleteDocument(id: string) {
  const userId = await requireUserId();
  await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.user_id, userId)));
  revalidatePath("/");
  return { success: true };
}
