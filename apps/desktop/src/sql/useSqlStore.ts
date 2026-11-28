import { create } from "zustand";
import type { SqlResult, TableInfo } from "@/shared/desktop-api";
import type { Dataset } from "@logixzen/shared/content";
import type { EngineDialect, EngineOptionId } from "@/shared/engines";
import { ENGINE_CATALOG } from "@/shared/engine-catalog";
import {
  parseConnectStatement,
  parseCreateDatabase,
  parseDropDatabase,
  parseUseStatement,
  splitBatches,
  splitSqlStatements,
} from "@/shared/sql";
import { usePackStore } from "@/stores/usePackStore";
import {
  adaptSchemaSqlToDialect,
  looksLikeSqliteSchema,
} from "@/shared/dialect-sql";
import {
  datasetMatchesEngineDb,
  isDatasetForEngine,
  normalizeDbKey,
  slugify,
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
  autoConnect: () => Promise<void>;
  activateDataset: (
    datasetId: string | null,
    options?: { reset?: boolean },
  ) => Promise<void>;
  getActiveDataset: () => Dataset | null;
  execute: (sql: string) => Promise<void>;
  refreshSchema: () => Promise<void>;
  reseed: () => Promise<void>;
  clearError: () => void;
}

const BRIDGE_ERROR = "Desktop bridge unavailable. Run the Electron app.";
const NO_ENGINE_ERROR =
  "No SQL engine installed — open Databases or Engine Setup to install SQLite, PostgreSQL, MySQL, or SQL Server.";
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

function readSavedDatasets(): Partial<Record<EngineOptionId, string>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ACTIVE_DATASET_BY_ENGINE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Partial<Record<EngineOptionId, string>>)
      : {};
  } catch {
    return {};
  }
}

function persistSavedDataset(
  optionId: EngineOptionId,
  datasetId: string | null,
): void {
  if (typeof window === "undefined") return;
  const current = readSavedDatasets();
  if (datasetId === null) {
    delete current[optionId];
  } else {
    current[optionId] = datasetId;
  }
  try {
    window.localStorage.setItem(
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
  return normalizeDbKey(dataset.name) || fromId || "db";
}

function resolveAdaptedSetupSql(
  dataset: Dataset,
  targetDialect: EngineDialect,
): string {
  const sourceDialect = dataset.dialect ?? "sqlite";
  if (
    dataset.setupSql &&
    targetDialect !== sourceDialect &&
    (sourceDialect === "sqlite" || looksLikeSqliteSchema(dataset.setupSql))
  ) {
    return adaptSchemaSqlToDialect(dataset.setupSql, targetDialect);
  }
  return dataset.setupSql;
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

    autoConnect: async () => {
      const bridge = window.logixzen?.database;
      const setupBridge = window.logixzen?.setup;
      if (!bridge) {
        set({
          connectionStatus: "failed",
          error: BRIDGE_ERROR,
          isInitialized: false,
        });
        return;
      }

      set({ connectionStatus: "connecting", error: null });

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
          error: null,
        });
        return;
      }

      const entry = ENGINE_CATALOG.find((c) => c.id === optionId);
      const engineName = entry?.displayName ?? optionId;
      const dialect = entry?.dialect ?? "sqlite";

      const prevDatasetId = get().activeDatasetId;
      const allDatabases = usePackStore.getState().databases;
      const prevDataset = prevDatasetId
        ? allDatabases.find((d) => d.id === prevDatasetId)
        : undefined;

      set({
        activeOptionId: optionId,
        activeEngineName: engineName,
        activeDialect: dialect,
        engineInstalled: true,
      });

      try {
        await reconcileDatabases();
        let activeName = await bridge.active();
        const refreshedDatabases = usePackStore.getState().databases;

        if (activeName === null) {
          const savedMap = readSavedDatasets();
          const savedId = savedMap[optionId];
          const savedDataset = savedId
            ? refreshedDatabases.find(
                (item) =>
                  item.id === savedId && isDatasetForEngine(item, optionId),
              )
            : undefined;
          const fallbackShared =
            savedDataset ??
            (prevDataset && !prevDataset.engineId && isDatasetForEngine(prevDataset, optionId)
              ? prevDataset
              : undefined) ??
            refreshedDatabases.find(
              (item) =>
                item.engineId === optionId ||
                (!item.engineId && isDatasetForEngine(item, optionId)),
            );

          if (fallbackShared !== undefined) {
            const initSql = resolveAdaptedSetupSql(fallbackShared, dialect);
            await bridge.initialize(
              initSql,
              datasetSqlTargetName(fallbackShared),
              false,
            );
            activeName = await bridge.active();
          }
        }

        const tables = await bridge.getSchema();
        set({
          schema: tables,
          isInitialized: true,
          connectionStatus: "ready",
          error: null,
        });
        syncActiveDataset(activeName, optionId);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          connectionStatus: "failed",
          isInitialized: false,
          error: `Could not connect to ${engineName}: ${msg}`,
        });
      }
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
        usePackStore
          .getState()
          .databases.find((item) => item.id === datasetId) ?? null;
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
          persistSavedDataset(activeOptionId, null);
          set({ schema: [], isInitialized: true, isLoading: false });
          return;
        }
        const activeDialect = get().activeDialect;
        const initSql = resolveAdaptedSetupSql(dataset, activeDialect);
        await bridge.initialize(
          initSql,
          datasetSqlTargetName(dataset),
          options?.reset === true,
        );
        persistSavedDataset(activeOptionId, dataset.id);
        set({ isInitialized: true, isLoading: false });
        await get().refreshSchema();
      } catch (error: unknown) {
        set({
          error: error instanceof Error ? error.message : String(error),
          isLoading: false,
          isInitialized: false,
        });
      }
    },

    getActiveDataset: () => {
      const { activeDatasetId, activeOptionId } = get();
      const databases = usePackStore.getState().databases;
      const dataset = databases.find((item) => item.id === activeDatasetId);
      if (!dataset || !isDatasetForEngine(dataset, activeOptionId)) {
        return null;
      }
      return dataset;
    },

    execute: async (sql) => {
      if (!get().engineInstalled) {
        set({ error: NO_ENGINE_ERROR, lastResult: null });
        return;
      }
      const prepared = await prepareDatabases(sql);
      if (!prepared) return;
      const outcome = await runSql(sql);
      if (outcome === null) return;
      await reconcileDatabases();
    },

    refreshSchema: async () => {
      const bridge = window.logixzen?.database;
      if (bridge === undefined || !get().engineInstalled) return;
      try {
        const tables = await bridge.getSchema();
        set({ schema: tables, isInitialized: true });
        const { activeDatasetId } = get();
        if (activeDatasetId !== null) {
          syncDatasetTables(activeDatasetId, tables);
        }
      } catch (error: unknown) {
        set({ error: error instanceof Error ? error.message : String(error) });
      }
    },

    reseed: () => {
      const dataset = get().getActiveDataset();
      if (dataset === null) return Promise.resolve();
      return get().activateDataset(dataset.id, { reset: true });
    },

    clearError: () => set({ error: null }),
  }),
);

async function runSql(sql: string): Promise<{ results: SqlResult[] } | null> {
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
    const active = await bridge.active();
    syncActiveDataset(active, useSqlStore.getState().activeOptionId);
    return { results };
  } catch (error: unknown) {
    useSqlStore.setState({
      error: error instanceof Error ? error.message : String(error),
      isLoading: false,
      lastResult: null,
      resultVersion: useSqlStore.getState().resultVersion + 1,
    });
    return null;
  }
}

function collectDatabaseTargets(sql: string): string[] {
  const names: string[] = [];
  for (const batch of splitBatches(sql)) {
    for (const statement of splitSqlStatements(batch.join("\n"))) {
      const use = parseUseStatement(statement.sql) ?? parseConnectStatement(statement.sql);
      if (use !== null) {
        names.push(use);
        continue;
      }
      const created = parseCreateDatabase(statement.sql);
      if (created !== null) {
        names.push(created.name);
        continue;
      }
      const dropped = parseDropDatabase(statement.sql);
      if (dropped !== null) names.push(dropped.name);
    }
  }
  return names;
}

async function prepareDatabases(sql: string): Promise<boolean> {
  const bridge = window.logixzen?.database;
  if (bridge === undefined) {
    useSqlStore.setState({ error: BRIDGE_ERROR });
    return false;
  }
  const activeOptionId = useSqlStore.getState().activeOptionId;
  const targets = collectDatabaseTargets(sql);
  if (targets.length === 0) return true;

  const loaded = new Set(
    (await bridge.list()).map((name) => normalizeDbKey(name)),
  );
  const active = await bridge.active();
  const store = usePackStore.getState();
  let loadedAny = false;

  for (const name of targets) {
    const key = normalizeDbKey(name);
    if (!key || loaded.has(key)) continue;
    const dataset = store.databases.find(
      (item) =>
        isDatasetForEngine(item, activeOptionId) &&
        datasetMatchesEngineDb(item, name, activeOptionId) &&
        item.setupSql.trim().length > 0,
    );
    if (dataset === undefined) continue;
    const activeDialect = useSqlStore.getState().activeDialect;
    const initSql = resolveAdaptedSetupSql(dataset, activeDialect);
    await bridge.initialize(initSql, datasetSqlTargetName(dataset));
    loaded.add(key);
    loadedAny = true;
  }

  if (loadedAny && active !== null) {
    try {
      await bridge.use(active);
    } catch {
      const dataset = usePackStore
        .getState()
        .databases.find(
          (item) =>
            isDatasetForEngine(item, activeOptionId) &&
            datasetMatchesEngineDb(item, active, activeOptionId),
        );
      if (dataset !== undefined) {
        useSqlStore.setState({ activeDatasetId: dataset.id });
      }
    }
  }
  return true;
}

async function reconcileDatabases(): Promise<void> {
  const bridge = window.logixzen?.database;
  if (bridge === undefined || !useSqlStore.getState().engineInstalled) return;
  const { activeOptionId, activeEngineName, activeDialect } =
    useSqlStore.getState();
  const loadedNames = await bridge.list();
  const loaded = new Set(loadedNames.map((name) => normalizeDbKey(name)));
  const store = usePackStore.getState();

  for (const rawName of loadedNames) {
    const lower = normalizeDbKey(rawName);
    if (!lower || SYSTEM_DATABASES.has(lower)) continue;
    const existsForEngine = store.databases.some(
      (item) =>
        isDatasetForEngine(item, activeOptionId) &&
        datasetMatchesEngineDb(item, rawName, activeOptionId),
    );
    if (existsForEngine) continue;
    store.addDataset({
      id: `${activeOptionId}-${slugify(rawName)}`,
      name: rawName,
      description: `Database on ${activeEngineName}.`,
      setupSql: "",
      tables: [],
      engineId: activeOptionId,
      dialect: activeDialect,
    });
  }

  for (const dataset of store.databases) {
    if (dataset.engineId !== activeOptionId) continue;
    if (dataset.setupSql.trim().length > 0) continue;
    if (!loaded.has(normalizeDbKey(dataset.name))) {
      store.removeDataset(dataset.id);
    }
  }

  const activeName = await bridge.active();
  syncActiveDataset(activeName, activeOptionId);
  await useSqlStore.getState().refreshSchema();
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
  persistSavedDataset(activeOptionId, dataset.id);
  if (dataset.id !== useSqlStore.getState().activeDatasetId) {
    useSqlStore.setState({ activeDatasetId: dataset.id });
  }
}

function syncDatasetTables(datasetId: string, tables: TableInfo[]): void {
  const pack = usePackStore.getState();
  const activeOptionId = useSqlStore.getState().activeOptionId;
  const dataset = pack.databases.find((item) => item.id === datasetId);
  if (!dataset || !isDatasetForEngine(dataset, activeOptionId)) return;
  if (dataset.setupSql.trim().length > 0 && dataset.tables.length > 0) return;
  pack.addDataset({
    ...dataset,
    tables: tablesToDatasetTables(tables),
  });
}
