import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const documents = sqliteTable("documents", {
  id: text().primaryKey(),
  user_id: text().notNull().default("dev-local"),
  title: text().notNull(),
  content: text().notNull(),
  lastModified: integer("last_modified", { mode: "timestamp" }).notNull(),
});

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
