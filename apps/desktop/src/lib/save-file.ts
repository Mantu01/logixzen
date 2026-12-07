import { exportToCsv, exportToJson } from "@logixzen/shared/utils";
import type { SqlResult } from "@/shared/desktop-api";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fallbackDownload(defaultPath: string, content: string): boolean {
  if (typeof document === "undefined") return false;
  const fileName = defaultPath.split(/[\\/]/).pop() || "query.sql";
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
  return true;
}

export async function saveTextFileAs(
  defaultPath: string,
  content: string,
  filters: Array<{ name: string; extensions: string[] }>,
): Promise<string | null> {
  const bridge = window.logixzen;
  if (bridge === undefined) {
    return fallbackDownload(defaultPath, content) ? defaultPath : null;
  }
  const filePath = await bridge.dialog.saveFile({ defaultPath, filters });
  if (filePath === null) {
    return null;
  }
  await bridge.files.writeText(filePath, content);
  return filePath;
}

export async function saveTextFile(
  defaultPath: string,
  content: string,
  filters: Array<{ name: string; extensions: string[] }>,
): Promise<boolean> {
  const savedPath = await saveTextFileAs(defaultPath, content, filters);
  return savedPath !== null;
}

export async function copyTextSafely(
  text: string,
  onError?: (message: string) => void,
): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      throw new Error("Clipboard is unavailable in this environment.");
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    onError?.(errorText(error));
    return false;
  }
}

type ExportableResult = Pick<SqlResult, "columns" | "rows">;

export function exportResultHandlers(
  filePrefix: string,
  onError?: (message: string) => void,
) {
  const runSave = (fileName: string, content: string, filters: Array<{ name: string; extensions: string[] }>) => {
    void saveTextFile(fileName, content, filters).catch((error) => {
      onError?.(`Failed to save ${fileName}: ${errorText(error)}`);
    });
  };

  return {
    onCopy: (item: ExportableResult) => {
      void copyTextSafely(exportToCsv(item), (msg) =>
        onError?.(`Failed to copy results: ${msg}`),
      );
    },
    onExportCsv: (item: ExportableResult) => {
      runSave(`${filePrefix}.csv`, exportToCsv(item), [
        { name: "CSV", extensions: ["csv"] },
      ]);
    },
    onExportJson: (item: ExportableResult) => {
      runSave(`${filePrefix}.json`, exportToJson(item), [
        { name: "JSON", extensions: ["json"] },
      ]);
    },
  };
}
