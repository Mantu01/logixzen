import { create } from "zustand";
import { quoteIdent } from "@/lib/studio-sql";
import {
  deletePersistentValue,
  readPersistentValue,
  writePersistentValue,
} from "@/lib/native-storage";
import type { SqlResult, TableInfo } from "@/shared/desktop-api";
import type { Dataset } from "@logixzen/shared/content";
import type { EngineDialect, EngineOptionId } from "@/shared/engines";
import { ENGINE_CATALOG } from "@/shared/engine-catalog";
import { BRIDGE_ERROR, errorMessage, NO_ENGINE_ERROR, slugify } from "@/shared/format";
import { usePackStore } from "@/stores/usePackStore";
import { resolveAdaptedSetupSql } from "@/shared/dialect-sql";
import { stripSqlStringsAndComments } from "@/shared/sql";
import {
  datasetMatchesEngineDb,
  isDatasetForEngine,
  normalizeDbKey,
  tablesToDatasetTables,
} from "@/lib/dataset-from-sql";

type ConnectionState =
  | "disconnected"
  | "connecting"
  | "ready"
  | "failed"
  | "needs-repair";

interface SqlStoreState {
  isInitialized: boolean;
  isLoading: boolean;
  lastResult: SqlResult[] | null;
  resultVersion: number;
  schema: TableInfo[];
  error: string | null;
  activeDatasetId: string | null;
  activeOptionId: EngineOptionId;
  activeEngineName: string;
  activeDialect: EngineDialect;
  connectionStatus: ConnectionState;
  engineInstalled: boolean;
}

interface SqlStoreActions {
  autoConnect: (options?: { force?: boolean }) => Promise<void>;
  activateDataset: (
    datasetId: string | null,
    options?: { reset?: boolean },
  ) => Promise<void>;
  getActiveDataset: () => Dataset | null;
  execute: (sql: string) => Promise<void>;
  refreshSchema: (force?: boolean) => Promise<void>;
  dropDatabase: (datasetId: string) => Promise<void>;
  clearAllDatabases: () => Promise<void>;
  reseed: () => Promise<void>;
  clearError: () => void;
}

const ACTIVE_DATASET_BY_ENGINE_KEY = "logixzen.activeDatasetByEngine";

const SYSTEM_DATABASES = new Set([
  "postgres",
  "template0",
  "template1",
  "master",
  "tempdb",
  "model",
  "msdb",
  "mysql",
  "information_schema",
  "performance_schema",
  "sys",
]);

let activeConnectPromise: Promise<void> | null = null;

async function waitForPackHydration(): Promise<void> {
  if (usePackStore.getState().hydrated || usePackStore.persist.hasHydrated()) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1500);
    const unsub = usePackStore.persist.onFinishHydration(() => {
      clearTimeout(timer);
      unsub();
      resolve();
    });
  });
}

async function readSavedDatasets(): Promise<Partial<Record<EngineOptionId, string>>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = await readPersistentValue(ACTIVE_DATASET_BY_ENGINE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Partial<Record<EngineOptionId, string>>)
      : {};
  } catch {
    return {};
  }
}

async function persistSavedDataset(
  optionId: EngineOptionId,
  datasetId: string | null,
): Promise<void> {
  if (typeof window === "undefined") return;
  const current = await readSavedDatasets();
  if (datasetId === null) delete current[optionId];
  else current[optionId] = datasetId;
  try {
    await writePersistentValue(
      ACTIVE_DATASET_BY_ENGINE_KEY,
      JSON.stringify(current),
    );
  } catch {}
}

function datasetSqlTargetName(dataset: Dataset): string {
  const fromId = normalizeDbKey(dataset.id);
  const fromName = normalizeDbKey(dataset.name);
  if (
    !dataset.engineId &&
    fromId.length > 0 &&
    fromName.length > 0 &&
    fromName !== fromId &&
    fromName.startsWith(`${fromId}_`)
  ) {
    return fromId;
  }
  return fromName || fromId || "db";
}

export const useSqlStore = create<SqlStoreState & SqlStoreActions>()(
  (set, get) => ({
    isInitialized: false,
    isLoading: false,
    lastResult: null,
    resultVersion: 0,
    schema: [],
    error: null,
    activeDatasetId: null,
    activeOptionId: "sqlite",
    activeEngineName: "No engine",
    activeDialect: "sqlite",
    connectionStatus: "disconnected",
    engineInstalled: false,

    autoConnect: async (options) => {
      if (activeConnectPromise !== null) {
        return activeConnectPromise;
      }
      activeConnectPromise = (async () => {
        const bridge = window.logixzen?.database;
        const setupBridge = window.logixzen?.setup;
        if (!bridge) {
          set({
            connectionStatus: "failed",
            error: BRIDGE_ERROR,
            isInitialized: false,
            lastResult: null,
          });
          return;
        }

        let optionId: EngineOptionId | null = null;
        if (setupBridge?.getActiveEngine) {
          try {
            const activeRes = await setupBridge.getActiveEngine();
            if (activeRes.ok && activeRes.data) {
              optionId = activeRes.data;
            }
          } catch {
            optionId = null;
          }
        }

        if (!optionId) {
          set({
            activeOptionId: "sqlite",
            activeEngineName: "No engine",
            activeDialect: "sqlite",
            connectionStatus: "disconnected",
            engineInstalled: false,
            isInitialized: false,
            activeDatasetId: null,
            schema: [],
            lastResult: null,
            error: null,
          });
          return;
        }

        const currentState = get();
        if (
          !options?.force &&
          currentState.isInitialized &&
          currentState.connectionStatus === "ready" &&
          currentState.engineInstalled &&
          currentState.activeOptionId === optionId
        ) {
          return;
        }

        set({ connectionStatus: "connecting", error: null });

        const entry = ENGINE_CATALOG.find((c) => c.id === optionId);
        const engineName = entry?.displayName ?? optionId;
        const dialect = entry?.dialect ?? "sqlite";

        set({
          activeOptionId: optionId,
          activeEngineName: engineName,
          activeDialect: dialect,
          engineInstalled: true,
        });

        try {
          await waitForPackHydration();
          const reconciled = await reconcileDatabases({ skipSchema: true });
          let activeName = reconciled?.activeName ?? (await bridge.active());
          const loadedNames = reconciled?.loadedNames ?? (await bridge.list());

          if (activeName === null) {
            const savedId = (await readSavedDatasets())[optionId];
            if (savedId) {
              const savedDataset = usePackStore
                .getState()
                .databases.find((item) => item.id === savedId && isDatasetForEngine(item, optionId));
              const existingName = savedDataset
                ? loadedNames.find((name) => datasetMatchesEngineDb(savedDataset, name, optionId))
                : undefined;
              if (existingName !== undefined) {
                await bridge.use(existingName);
                activeName = existingName;
              }
            }
          }

          if (activeName === null) {
            const loadedUserDbs = loadedNames.filter(
              (name) => !SYSTEM_DATABASES.has(normalizeDbKey(name)),
            );
            if (loadedUserDbs.length === 0) {
              const usable = usePackStore
                .getState()
                .databases.filter((item) => isDatasetForEngine(item, optionId) && item.setupSql.trim().length > 0);
              const initial =
                usable.find((item) => normalizeDbKey(item.name) === "school") ??
                (usable.length === 1 ? usable[0] : undefined);
              if (initial !== undefined) {
                const initSql = resolveAdaptedSetupSql(
                  initial.setupSql,
                  initial.dialect,
                  dialect,
                );
                await bridge.initialize(initSql, datasetSqlTargetName(initial), false);
                activeName = await bridge.active();
              }
            }
          }

          const tables = activeName !== null ? await bridge.getSchema() : [];
          set({
            schema: tables,
            isInitialized: true,
            connectionStatus: "ready",
            error: null,
            ...(activeName === null ? { activeDatasetId: null, lastResult: null } : {}),
          });
          syncActiveDataset(activeName, optionId);
          if (activeName !== null) {
            const currentId = useSqlStore.getState().activeDatasetId;
            if (currentId !== null) syncDatasetTables(currentId, tables);
          }
        } catch (err: unknown) {
          set({
            connectionStatus: "failed",
            isInitialized: false,
            error: `Could not connect to ${engineName}: ${errorMessage(err)}`,
          });
        }
      })().finally(() => {
        activeConnectPromise = null;
      });
      return activeConnectPromise;
    },

    activateDataset: async (datasetId, options) => {
      const bridge = window.logixzen?.database;
      if (bridge === undefined) {
        set({ error: BRIDGE_ERROR, isInitialized: false });
        return;
      }
      if (!get().engineInstalled) {
        set({ error: NO_ENGINE_ERROR });
        return;
      }
      const dataset =
        usePackStore.getState().databases.find((item) => item.id === datasetId) ?? null;
      const activeOptionId = get().activeOptionId;
      if (dataset && !isDatasetForEngine(dataset, activeOptionId)) {
        set({
          error: `Database "${dataset.name}" belongs to ${dataset.engineId}. Switch engine before activating it.`,
        });
        return;
      }
      set({
        isLoading: true,
        error: null,
        lastResult: null,
        activeDatasetId: datasetId,
      });
      try {
        if (dataset === null) {
          await persistSavedDataset(activeOptionId, null);
          set({ schema: [], isInitialized: true, isLoading: false });
          return;
        }
        const initSql = resolveAdaptedSetupSql(dataset.setupSql, dataset.dialect, get().activeDialect);
        await bridge.initialize(initSql, datasetSqlTargetName(dataset), options?.reset === true);
        await persistSavedDataset(activeOptionId, dataset.id);
        set({ isInitialized: true, isLoading: false });
        await get().refreshSchema();
      } catch (error: unknown) {
        set({
          error: errorMessage(error),
          isLoading: false,
          isInitialized: false,
        });
      }
    },

    getActiveDataset: () => {
      const { activeDatasetId, activeOptionId } = get();
      const dataset = usePackStore.getState().databases.find((item) => item.id === activeDatasetId);
      if (!dataset || !isDatasetForEngine(dataset, activeOptionId)) return null;
      return dataset;
    },

    execute: async (sql) => {
      if (!get().engineInstalled) {
        set({ error: NO_ENGINE_ERROR, lastResult: null });
        return;
      }
      const stripped = stripSqlStringsAndComments(sql, get().activeDialect);
      const mutatesDb =
        /^\s*\\c\b|\b(CREATE\s+(?:DATABASE|SCHEMA)|DROP\s+(?:DATABASE|SCHEMA)|USE|CONNECT)\b/i.test(
          stripped,
        );
      const mutatesSchema =
        mutatesDb ||
        /\b(CREATE|ALTER|DROP|RENAME|TRUNCATE|ATTACH|DETACH)\b/i.test(stripped);
      const outcome = await runSql(sql, mutatesDb);
      if (outcome === null) return;
      if (mutatesDb) await reconcileDatabases();
      else if (mutatesSchema) await get().refreshSchema();
    },

    refreshSchema: async (force = false) => {
      const bridge = window.logixzen?.database;
      if (bridge === undefined || !get().engineInstalled) return;
      try {
        const tables = await bridge.getSchema(force);
        const current = get().schema;
        const schemaUnchanged = schemasMatch(current, tables);
        set({
          schema: schemaUnchanged ? current : tables,
          isInitialized: true,
        });
        const { activeDatasetId } = get();
        if (activeDatasetId !== null) {
          syncDatasetTables(activeDatasetId, schemaUnchanged ? current : tables);
        }
      } catch (error: unknown) {
        set({ error: errorMessage(error) });
      }
    },

    dropDatabase: async (datasetId) => {
      const bridge = window.logixzen?.database;
      const store = usePackStore.getState();
      const dataset = store.databases.find((item) => item.id === datasetId);
      if (!dataset) return;
      const { activeOptionId, activeDialect, activeDatasetId } = get();
      if (
        bridge !== undefined &&
        get().engineInstalled &&
        (!dataset.engineId || dataset.engineId === activeOptionId)
      ) {
        const targetName = datasetSqlTargetName(dataset);
        const loaded = await bridge.list();
        const exists = loaded.some((name) => normalizeDbKey(name) === normalizeDbKey(targetName));
        if (exists) {
          const quoted = activeDialect === "sqlite" ? targetName : quoteIdent(targetName, activeDialect);
          const dropSql =
            activeDialect === "postgres"
              ? `DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`
              : `DROP DATABASE IF EXISTS ${quoted}`;
          const res = await bridge.execute(dropSql);
          const failed = res.find((item) => item.error !== undefined);
          if (failed?.error) throw new Error(failed.error);
        }
      }
      store.removeDataset(datasetId);
      if (activeDatasetId === datasetId) {
        await persistSavedDataset(activeOptionId, null);
        set({ activeDatasetId: null, schema: [], lastResult: null });
      }
      await reconcileDatabases();
    },

    clearAllDatabases: async () => {
      const bridge = window.logixzen?.database;
      const { engineInstalled, activeDialect } = get();
      if (bridge !== undefined && engineInstalled) {
        try {
          const loaded = await bridge.list();
          for (const rawName of loaded) {
            const normalized = normalizeDbKey(rawName);
            if (!normalized || SYSTEM_DATABASES.has(normalized)) continue;
            const quoted =
              activeDialect === "sqlite"
                ? rawName
                : quoteIdent(rawName, activeDialect);
            const dropSql =
              activeDialect === "postgres"
                ? `DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`
                : `DROP DATABASE IF EXISTS ${quoted}`;
            try {
              await bridge.execute(dropSql);
            } catch {}
          }
        } catch {}
      }
      usePackStore.getState().resetAll();
      await deletePersistentValue(ACTIVE_DATASET_BY_ENGINE_KEY);
      set({ activeDatasetId: null, schema: [], lastResult: null });
    },

    reseed: () => {
      const dataset = get().getActiveDataset();
      if (dataset === null) return Promise.resolve();
      return get().activateDataset(dataset.id, { reset: true });
    },

    clearError: () => set({ error: null }),
  }),
);

async function runSql(
  sql: string,
  checkActiveDb: boolean,
): Promise<{ results: SqlResult[] } | null> {
  const bridge = window.logixzen?.database;
  if (bridge === undefined) {
    useSqlStore.setState({ error: BRIDGE_ERROR });
    return null;
  }
  useSqlStore.setState({ isLoading: true, error: null });
  try {
    const results = await bridge.execute(sql);
    const failed = results.find((result) => result.error !== undefined);
    useSqlStore.setState({
      lastResult: results,
      resultVersion: useSqlStore.getState().resultVersion + 1,
      isLoading: false,
      error: failed?.error ?? null,
    });
    if (checkActiveDb) {
      const active = await bridge.active();
      syncActiveDataset(active, useSqlStore.getState().activeOptionId);
    }
    return { results };
  } catch (error: unknown) {
    useSqlStore.setState({
      error: errorMessage(error),
      isLoading: false,
      lastResult: null,
      resultVersion: useSqlStore.getState().resultVersion + 1,
    });
    return null;
  }
}

async function reconcileDatabases(options?: {
  skipSchema?: boolean;
}): Promise<{ activeName: string | null; loadedNames: string[] } | null> {
  const bridge = window.logixzen?.database;
  if (bridge === undefined || !useSqlStore.getState().engineInstalled) return null;
  const { activeOptionId, activeEngineName, activeDialect } = useSqlStore.getState();
  const [loadedNames, activeName] = await Promise.all([bridge.list(), bridge.active()]);
  const loaded = new Set(loadedNames.map((name) => normalizeDbKey(name)));
  const store = usePackStore.getState();

  const added: Dataset[] = [];
  for (const rawName of loadedNames) {
    const lower = normalizeDbKey(rawName);
    if (!lower || SYSTEM_DATABASES.has(lower)) continue;
    const existsForEngine = store.databases.some(
      (item) =>
        isDatasetForEngine(item, activeOptionId) &&
        datasetMatchesEngineDb(item, rawName, activeOptionId),
    );
    if (existsForEngine) continue;
    added.push({
      id: `${activeOptionId}-${slugify(rawName)}`,
      name: rawName,
      description: `Database on ${activeEngineName}.`,
      setupSql: "",
      tables: [],
      engineId: activeOptionId,
      dialect: activeDialect,
    });
  }

  const removedIds = store.databases
    .filter(
      (dataset) =>
        dataset.engineId === activeOptionId &&
        dataset.setupSql.trim().length === 0 &&
        !loaded.has(normalizeDbKey(dataset.name)),
    )
    .map((dataset) => dataset.id);

  store.syncEngineDatasets(added, removedIds);
  syncActiveDataset(activeName, activeOptionId);
  if (!options?.skipSchema) {
    await useSqlStore.getState().refreshSchema();
  }
  return { activeName, loadedNames };
}

function syncActiveDataset(
  activeName: string | null,
  activeOptionId: EngineOptionId,
): void {
  if (activeName === null) {
    if (useSqlStore.getState().activeDatasetId !== null) {
      useSqlStore.setState({ activeDatasetId: null });
    }
    return;
  }
  const databases = usePackStore.getState().databases;
  const dataset =
    databases.find(
      (item) =>
        item.engineId === activeOptionId &&
        datasetMatchesEngineDb(item, activeName, activeOptionId),
    ) ??
    databases.find(
      (item) =>
        !item.engineId &&
        datasetMatchesEngineDb(item, activeName, activeOptionId),
    );
  if (dataset === undefined) return;
  void persistSavedDataset(activeOptionId, dataset.id);
  if (dataset.id !== useSqlStore.getState().activeDatasetId) {
    useSqlStore.setState({ activeDatasetId: dataset.id });
  }
}

function schemasMatch(a: TableInfo[], b: TableInfo[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((ta, idx) => {
    const tb = b[idx]!;
    return (
      ta.name === tb.name &&
      ta.columns.length === tb.columns.length &&
      ta.foreignKeys.length === tb.foreignKeys.length &&
      ta.columns.every((ca, cIdx) => {
        const cb = tb.columns[cIdx]!;
        return (
          ca.name === cb.name &&
          ca.type === cb.type &&
          ca.notNull === cb.notNull &&
          ca.primaryKey === cb.primaryKey &&
          Boolean(ca.autoIncrement) === Boolean(cb.autoIncrement) &&
          ca.defaultValue === cb.defaultValue
        );
      }) &&
      ta.foreignKeys.every((fa, fIdx) => {
        const fb = tb.foreignKeys[fIdx]!;
        return fa.from === fb.from && fa.table === fb.table && fa.to === fb.to;
      })
    );
  });
}

function syncDatasetTables(datasetId: string, tables: TableInfo[]): void {
  const pack = usePackStore.getState();
  const activeOptionId = useSqlStore.getState().activeOptionId;
  const dataset = pack.databases.find((item) => item.id === datasetId);
  if (!dataset || !isDatasetForEngine(dataset, activeOptionId)) return;
  const nextTables = tablesToDatasetTables(tables);
  if (JSON.stringify(dataset.tables) === JSON.stringify(nextTables)) return;
  pack.addDataset({
    ...dataset,
    tables: nextTables,
  });
}
