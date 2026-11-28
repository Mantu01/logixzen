"use client";

import dynamic from "next/dynamic";
import type { EditorProps } from "@monaco-editor/react";
import { useProgressStore } from "@/stores/useProgressStore";
import { useThemeStore } from "@/stores/useThemeStore";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-editor font-mono text-[11px] text-muted-dim">
      Loading editor...
    </div>
  ),
});

export interface SqlEditorProps {
  value: string;
  onChange?: (value: string | undefined) => void;
  onRun: () => void;
  theme?: "vs-dark" | "vs";
  readOnly?: boolean;
}

export function SqlEditor({
  value,
  onChange,
  onRun,
  theme,
  readOnly = false,
}: SqlEditorProps): React.ReactElement {
  const appTheme = useThemeStore((s) => s.theme);
  const editorFontSize = useProgressStore((s) => s.settings.editorFontSize);
  const resolvedTheme =
    theme ?? (appTheme === "light" ? "vs" : "vs-dark");

  return (
    <MonacoEditor
      height="100%"
      language="sql"
      theme={resolvedTheme}
      value={value}
      onChange={onChange}
      options={
        {
          readOnly,
          minimap: { enabled: false },
          fontSize: editorFontSize,
          lineHeight: Math.round(editorFontSize * 1.5),
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          wordWrap: "on",
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 2,
          insertSpaces: true,
          folding: true,
          lineNumbers: "on",
          renderLineHighlight: "all",
          contextmenu: false,
          quickSuggestions: true,
          suggestOnTriggerCharacters: true,
          acceptSuggestionOnEnter: "on",
          snippetSuggestions: "top",
          cursorBlinking: "solid",
          cursorSmoothCaretAnimation: "off",
          smoothScrolling: false,
          selectionHighlight: true,
          scrollbar: { vertical: "auto", horizontal: "auto", useShadows: false },
          padding: { top: 8, bottom: 8 },
          renderWhitespace: "selection",
          hideCursorInOverviewRuler: true,
          overviewRulerBorder: false,
          glyphMargin: false,
          lineDecorationsWidth: 8,
          copyWithSyntaxHighlighting: true,
          multiCursorModifier: "alt",
          links: false,
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
        } satisfies EditorProps["options"]
      }
      onMount={(editor) => {
        if (!editor) return;
        editor.onKeyDown((event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.browserEvent.key === "Enter"
          ) {
            event.preventDefault();
            onRun();
          }
        });
      }}
    />
  );
}
