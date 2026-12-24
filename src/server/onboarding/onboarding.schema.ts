import { sql } from "drizzle-orm";
import { check, integer, sqliteTable } from "drizzle-orm/sqlite-core";

export const onboardingState = sqliteTable(
  "onboarding_state",
  {
    id: integer("id").primaryKey(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [check("onboarding_state_single_row", sql`${table.id} = 1`)],
);
