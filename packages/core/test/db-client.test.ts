import { Pool } from "pg";
import { expect, test, vi } from "vitest";
import { createDb } from "../src/db/client.ts";

test("createDb passes the pool size and hands the pool to onPool", async () => {
  const onPool = vi.fn();
  createDb("postgres://nobody@127.0.0.1:1/none", { max: 3, onPool });
  expect(onPool).toHaveBeenCalledTimes(1);
  const pool = onPool.mock.calls[0]![0] as Pool;
  expect(pool).toBeInstanceOf(Pool);
  expect(pool.options.max).toBe(3);
  await pool.end();
});
