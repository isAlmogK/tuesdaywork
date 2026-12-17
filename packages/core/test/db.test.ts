import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { createDb } from "../src/db/client.ts";

test("connects to the test database", async () => {
  const db = createDb(process.env.DATABASE_URL!);
  const res = await db.execute(sql`select current_database() as name`);
  expect(res.rows[0]?.name).toBe("tuesday_test");
  await db.$client.end();
});
