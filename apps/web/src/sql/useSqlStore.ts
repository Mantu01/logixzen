import { create } from "zustand";
import type { SqlResult, TableInfo } from "@logixzen/shared/sql-engine";
import { WebSqlEngine } from "./WebSqlEngine";

interface SqlStoreState {
  engine: WebSqlEngine | null;
  isInitialized: boolean;
  isLoading: boolean;
  lastResult: SqlResult[] | null;
  schema: TableInfo[] | null;
  error: string | null;
}

interface SqlStoreActions {
  initialize: (setupSql?: string) => Promise<void>;
  execute: (sql: string) => Promise<void>;
  refreshSchema: () => Promise<void>;
  close: () => Promise<void>;
  loadDatabase: (data: Uint8Array) => Promise<void>;
  serializeDatabase: () => Uint8Array | null;
  clearError: () => void;
}

type SqlStore = SqlStoreState & SqlStoreActions;

let activeInitPromise: Promise<void> | null = null;

export const useSqlStore = create<SqlStore>()((set, get) => ({
  engine: null,
  isInitialized: false,
  isLoading: false,
  lastResult: null,
  schema: null,
  error: null,

  initialize: async (setupSql?: string) => {
    if (activeInitPromise !== null && setupSql === undefined) {
      return activeInitPromise;
    }
    const run = (async (): Promise<void> => {
      const prev = get().engine;
      set({ isLoading: true, error: null });
      try {
        if (prev !== null) {
          await prev.close();
        }
        const engine = new WebSqlEngine();
        await engine.initialize(setupSql);
        const schema = await engine.getSchema();
        set({
          engine,
          isInitialized: true,
          isLoading: false,
          schema,
          lastResult: null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        set({
          engine: null,
          error: message,
          isLoading: false,
          isInitialized: false,
        });
      }
    })();
    activeInitPromise = run;
    try {
      await run;
    } finally {
      if (activeInitPromise === run) {
        activeInitPromise = null;
      }
    }
  },

  execute: async (sql: string) => {
    let { engine } = get();
    if (engine === null) {
      await get().initialize();
      engine = get().engine;
    }
    if (engine === null) {
      set({ error: "Database not initialized", lastResult: null });
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const results = await engine.execute(sql);
      set({ lastResult: results, isLoading: false });
      await get().refreshSchema();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, isLoading: false, lastResult: null });
    }
  },

  refreshSchema: async () => {
    const { engine } = get();
    if (engine === null) return;
    try {
      const schema = await engine.getSchema();
      set({ schema });
    } catch {
    }
  },

  close: async () => {
    const { engine } = get();
    if (engine !== null) await engine.close();
    set({
      engine: null,
      isInitialized: false,
      lastResult: null,
      schema: null,
      error: null,
    });
  },

  loadDatabase: async (data: Uint8Array) => {
    set({ isLoading: true, error: null });
    try {
      const engine = new WebSqlEngine();
      await engine.deserialize(data);
      const schema = await engine.getSchema();
      set({ engine, isInitialized: true, isLoading: false, schema });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, isLoading: false, isInitialized: false });
    }
  },

  serializeDatabase: () => {
    const { engine } = get();
    if (engine === null) return null;
    return engine.serialize();
  },

  clearError: () => set({ error: null }),
}));
