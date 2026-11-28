import type { SqlJsStatic } from "sql.js";

type InitSqlJsFn = (config?: {
  locateFile?: (file: string) => string;
}) => Promise<SqlJsStatic>;

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

export async function loadSqlWasm(): Promise<SqlJsStatic> {
  if (sqlJsPromise !== null) return sqlJsPromise;

  sqlJsPromise = (async (): Promise<SqlJsStatic> => {
    const mod = await import("sql.js");
    const candidate = mod.default as unknown;
    const initFn = (
      typeof candidate === "function"
        ? candidate
        : (candidate as { default?: InitSqlJsFn }).default
    ) as InitSqlJsFn | undefined;

    if (typeof initFn !== "function") {
      throw new Error("Failed to resolve sql.js initializer");
    }

    return initFn({
      locateFile: () => "/sql-wasm.wasm",
    });
  })().catch((err) => {
    sqlJsPromise = null;
    throw err;
  });

  return sqlJsPromise;
}
