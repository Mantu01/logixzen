"use client";

import { useCallback, useRef, useState } from "react";
import { Copy, Database, Download, HelpCircle, Upload } from "lucide-react";
import type { ValidationResult } from "@logixzen/shared/content";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@logixzen/ui/components/ui/dialog";
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@logixzen/ui/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import { cn } from "@logixzen/ui/lib/utils";
import { useImportManager } from "@/features/import/useImportManager";
import type { ImportSource, ImportTarget } from "@/features/import/validation";
import { ValidationReport } from "./ValidationReport";

type TemplateFormat = "database" | "questions" | "notes";

const SOURCE_OPTIONS: Array<{
  id: ImportSource;
  label: string;
  description: string;
  accept: string;
}> = [
  { id: "sql-file", label: "SQL File", description: ".sql, .txt", accept: ".sql,.txt" },
  { id: "csv-file", label: "CSV File", description: ".csv", accept: ".csv" },
  { id: "sqlite-file", label: "SQLite DB", description: ".db, .sqlite", accept: ".db,.sqlite,.sqlite3" },
  { id: "json-paste", label: "Paste JSON", description: "clipboard", accept: "" },
  { id: "json-file", label: "JSON File", description: ".json", accept: ".json" },
];

const TARGET_OPTIONS: Array<{ id: ImportTarget; label: string }> = [
  { id: "database", label: "Database" },
  { id: "progress", label: "Progress" },
  { id: "questions", label: "Questions" },
];

const TEMPLATE_PROMPTS: Record<TemplateFormat, string> = {
  database: `Generate a complete LogixZen database schema JSON. It must include:
- "id": unique dataset identifier
- "name": human-readable name
- "description": brief description
- "setupSql": all CREATE TABLE and INSERT statements as a single SQL string
- "tables": array of table metadata (name, columns with name/type/primaryKey/description, foreignKey references)`,
  questions: `Generate a LogixZen questions JSON array with topicId, difficulty, title, description, datasetId, hints, explanation, solutionSql, and testCases.`,
  notes: `Generate a LogixZen dialect notes JSON array with id, dialect, title, summary, content, tags, and examples.`,
};

const TEMPLATE_FILENAMES: Record<TemplateFormat, string> = {
  database: "schema-template.json",
  questions: "questions-template.json",
  notes: "notes-template.json",
};

export function ImportDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.ReactElement {
  const [source, setSource] = useState<ImportSource>("json-file");
  const [target, setTarget] = useState<ImportTarget>("database");
  const [content, setContent] = useState("");
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    importedItems: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copied, setCopied] = useState<TemplateFormat | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { importFile, importPaste, isImporting } = useImportManager({
    onImport: (result) => {
      setImportResult({
        success: result.success,
        importedItems: result.importedItems,
      });
      setValidation(result.validation);
    },
  });

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (!file) return;
      const result = await importFile(source, target, file);
      setValidation(result.validation);
      setImportResult({
        success: result.success,
        importedItems: result.importedItems,
      });
    },
    [source, target, importFile],
  );

  const handleFileSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      e.target.value = "";
      const result = await importFile(source, target, file);
      setValidation(result.validation);
      setImportResult({
        success: result.success,
        importedItems: result.importedItems,
      });
    },
    [source, target, importFile],
  );

  const handleValidate = useCallback(() => {
    void import("@/features/import/validation").then(({ validateContent }) => {
      setValidation(validateContent(source, target, content));
    });
  }, [source, target, content]);

  const handleRunImport = useCallback(async () => {
    const result = await importPaste(source, target, content);
    setImportResult({
      success: result.success,
      importedItems: result.importedItems,
    });
  }, [source, target, importPaste, content]);

  const templateKey: TemplateFormat =
    target === "database" ? "database" : target === "questions" ? "questions" : "notes";

  const downloadTemplate = (format: TemplateFormat): void => {
    const skeletons: Record<TemplateFormat, string> = {
      database: JSON.stringify(
        {
          version: 2,
          datasets: [
            {
              id: "my_database",
              name: "My Database",
              description: "Sample SQL database",
              setupSql:
                "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\nINSERT INTO users (name) VALUES ('Alice');",
              tables: [
                {
                  name: "users",
                  columns: [
                    { name: "id", type: "INTEGER", primaryKey: true },
                    { name: "name", type: "TEXT", notNull: true },
                  ],
                },
              ],
            },
          ],
        },
        null,
        2,
      ),
      questions: JSON.stringify(
        {
          version: 2,
          topics: [{ id: "select-basics", title: "SELECT Basics" }],
          questions: [],
        },
        null,
        2,
      ),
      notes: JSON.stringify({ version: 2, notes: [] }, null, 2),
    };

    const blob = new Blob([skeletons[format]], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = TEMPLATE_FILENAMES[format];
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyPrompt = useCallback((key: TemplateFormat) => {
    void navigator.clipboard.writeText(TEMPLATE_PROMPTS[key]);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  }, []);

  const selectedSourceMeta = SOURCE_OPTIONS.find((o) => o.id === source);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[14px]">
            <Upload className="size-4 text-primary" />
            Import Data
          </DialogTitle>
          <DialogDescription>
            Load SQL scripts, CSV files, SQLite snapshots, or JSON progress bundles.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel>Source</FieldLabel>
              <Select value={source} onValueChange={(v) => setSource(v as ImportSource)}>
                <SelectTrigger className="w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {SOURCE_OPTIONS.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Target</FieldLabel>
              <Select value={target} onValueChange={(v) => setTarget(v as ImportTarget)}>
                <SelectTrigger className="w-full font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {TARGET_OPTIONS.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>

          <div className="flex flex-col gap-2.5 border border-border bg-surface-alt p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              <HelpCircle className="size-3.5 text-primary" />
              Templates
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["database", "questions", "notes"] as const).map((fmt) => (
                <Button
                  key={fmt}
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => downloadTemplate(fmt)}
                >
                  <Download data-icon="inline-start" />
                  {fmt === "database" ? "Schema" : fmt === "questions" ? "Questions" : "Notes"} JSON
                </Button>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => copyPrompt(templateKey)}
                className="ml-auto"
              >
                <Copy data-icon="inline-start" />
                {copied === templateKey ? "Copied" : "Copy prompt"}
              </Button>
            </div>
            <pre className="max-h-20 overflow-auto border border-border bg-editor p-2 font-mono text-[10.5px] whitespace-pre-wrap text-muted">
              {TEMPLATE_PROMPTS[templateKey]}
            </pre>
          </div>

          {source !== "json-paste" ? (
            <div
              onDrop={handleDrop}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-2 border border-dashed p-6 text-center transition-colors",
                isDragging
                  ? "border-primary bg-primary/10"
                  : "border-border bg-surface-alt/40 hover:border-primary/50",
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={selectedSourceMeta?.accept ?? ""}
                onChange={handleFileSelect}
                className="hidden"
              />
              <Database className="size-6 text-muted-dim" />
              <span className="font-mono text-xs text-muted">
                {isDragging
                  ? "Drop file here"
                  : `Drop or click to select (${selectedSourceMeta?.description ?? ""})`}
              </span>
            </div>
          ) : (
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste your JSON here..."
              className="h-32 font-mono text-xs"
            />
          )}

          {validation ? <ValidationReport result={validation} /> : null}

          {importResult ? (
            <Alert
              variant={importResult.success ? "default" : "destructive"}
              className={
                importResult.success
                  ? "border-success/40 bg-success/10 text-success"
                  : undefined
              }
            >
              <AlertDescription className="font-mono text-xs">
                {importResult.success
                  ? `Imported ${importResult.importedItems} item(s)`
                  : "Import failed — check validation above"}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          {source === "json-paste" && content.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleValidate}
              disabled={isImporting}
            >
              Validate
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            onClick={() => void handleRunImport()}
            disabled={(source === "json-paste" && !content) || isImporting}
          >
            <Download data-icon="inline-start" />
            {isImporting ? "Importing..." : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
