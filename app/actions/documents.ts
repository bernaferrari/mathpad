"use server";

import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { v4 as uuidv4 } from "uuid";

export async function saveDocument(
  content: string,
  title: string = "Untitled",
  id?: string,
) {
  const docId = id || uuidv4();

  if (id) {
    // Update existing
    await db
      .update(documents)
      .set({ content, title, lastModified: new Date() })
      .where(eq(documents.id, id));
  } else {
    // Insert new
    await db.insert(documents).values({
      id: docId,
      title,
      content,
      lastModified: new Date(),
    });
  }

  revalidatePath("/");
  return { id: docId, success: true };
}

export async function getDocuments() {
  return await db
    .select()
    .from(documents)
    .orderBy(desc(documents.lastModified));
}

export async function getDocument(id: string) {
  const result = await db.select().from(documents).where(eq(documents.id, id));
  return result[0];
}

export async function deleteDocument(id: string) {
  await db.delete(documents).where(eq(documents.id, id));
  revalidatePath("/");
  return { success: true };
}
