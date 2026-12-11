"use client";

import type { FormEvent, ReactElement } from "react";
import { AlertTriangle, Check, Plus, Trash2 } from "lucide-react";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
import {
  createAiId,
  inferProviderName,
  isLocalBaseUrl,
  type DesktopAiModel,
} from "@/lib/addons/ai-models";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import { Button } from "@logixzen/ui/components/ui/button";
import { Field, FieldLabel } from "@logixzen/ui/components/ui/field";
import { Input } from "@logixzen/ui/components/ui/input";
import { Switch } from "@logixzen/ui/components/ui/switch";
import type {
  AiFeedback,
  ModelDraft,
  ProviderDraft,
} from "./use-ai-provider-settings";

export function ModelDraftForm({
  draft,
  providerName,
  busy,
  onChange,
  onCancel,
  onSubmit,
}: {
  draft: ModelDraft;
  providerName: string;
  busy: boolean;
  onChange: (next: ModelDraft) => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}): ReactElement {
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 border-t border-border bg-surface-alt/40 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-foreground">
          {draft.isNew
            ? `Add model to “${providerName}”`
            : `Edit model “${draft.name || draft.model}”`}
        </span>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="sub-model-name">Model display name</FieldLabel>
          <Input
            id="sub-model-name"
            value={draft.name}
            placeholder="GPT-4o Mini"
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
            className="bg-surface text-[12px]"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="sub-model-id">Model ID</FieldLabel>
          <Input
            id="sub-model-id"
            value={draft.model}
            placeholder="gpt-4o-mini"
            onChange={(event) => onChange({ ...draft, model: event.target.value })}
            className="bg-surface font-mono text-[12px]"
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-foreground">
          <Switch
            checked={draft.setAsDefault}
            onCheckedChange={(setAsDefault) => onChange({ ...draft, setAsDefault })}
          />
          Use as default model
        </label>
        <Button type="submit" size="xs" disabled={busy || draft.model.trim().length === 0}>
          <Check data-icon="inline-start" />
          Save model
        </Button>
      </div>
    </form>
  );
}

export function ProviderDraftForm({
  draft,
  busy,
  onChange,
  onClearKey,
  onCancel,
  onSubmit,
}: {
  draft: ProviderDraft;
  busy: boolean;
  onChange: (next: ProviderDraft) => void;
  onClearKey: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}): ReactElement {
  const updateModelRow = (id: string, patch: Partial<DesktopAiModel>): void =>
    onChange({
      ...draft,
      models: draft.models.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 border border-border bg-surface-alt/50 p-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <span className="text-[12.5px] font-semibold text-foreground">
          {draft.isNew ? "Add AI provider" : `Edit provider “${draft.name || "Provider"}”`}
        </span>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="ai-provider-name">Provider name</FieldLabel>
          <Input
            id="ai-provider-name"
            value={draft.name}
            placeholder={
              draft.baseUrl.trim() ? inferProviderName(draft.baseUrl) : "Auto from Base URL"
            }
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
            className="bg-surface text-[12px]"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="ai-provider-url">Base URL</FieldLabel>
          <Input
            id="ai-provider-url"
            value={draft.baseUrl}
            placeholder="https://api.openai.com/v1"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onChange({ ...draft, baseUrl: event.target.value })}
            className="bg-surface font-mono text-[12px]"
          />
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor="ai-provider-key">
          API key
          <span className="ml-1 font-normal text-muted-dim">
            {draft.hasExistingKey
              ? "stored in the OS keychain"
              : isLocalBaseUrl(draft.baseUrl)
                ? "optional for local endpoints"
                : "shared by all models under this provider"}
          </span>
        </FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="ai-provider-key"
            type="password"
            autoComplete="off"
            value={draft.apiKey}
            placeholder={draft.hasExistingKey ? "Enter a new key to replace" : "Paste API key"}
            onChange={(event) => onChange({ ...draft, apiKey: event.target.value })}
            className="min-w-48 flex-1 bg-surface font-mono text-[12px]"
          />
          {draft.hasExistingKey ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={onClearKey}
            >
              Clear key
            </Button>
          ) : null}
        </div>
      </Field>

      {draft.isNew ? (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="section-label">Models</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() =>
                onChange({
                  ...draft,
                  models: [...draft.models, { id: createAiId("model"), name: "", model: "" }],
                })
              }
            >
              <Plus data-icon="inline-start" />
              Add model
            </Button>
          </div>
          {draft.models.map((entry, idx) => (
            <div key={entry.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <Input
                aria-label={`Model ${idx + 1} display name`}
                value={entry.name}
                placeholder="Display name (e.g. GPT-4o Mini)"
                onChange={(event) => updateModelRow(entry.id, { name: event.target.value })}
                className="bg-surface text-[12px]"
              />
              <Input
                aria-label={`Model ${idx + 1} ID`}
                value={entry.model}
                placeholder="Model ID (e.g. gpt-4o-mini)"
                onChange={(event) => updateModelRow(entry.id, { model: event.target.value })}
                className="bg-surface font-mono text-[12px]"
              />
              {draft.models.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove model row"
                  className="text-muted hover:text-destructive"
                  onClick={() =>
                    onChange({
                      ...draft,
                      models: draft.models.filter((item) => item.id !== entry.id),
                    })
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-border pt-2.5">
        <Button
          type="submit"
          size="sm"
          disabled={
            busy ||
            draft.baseUrl.trim().length === 0 ||
            (draft.isNew && draft.models.every((m) => m.model.trim().length === 0))
          }
        >
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Check data-icon="inline-start" />
          )}
          Save provider
        </Button>
      </div>
    </form>
  );
}

export function FeedbackBanner({ feedback }: { feedback: AiFeedback }): ReactElement {
  return feedback.ok ? (
    <Alert className="border-success/40 bg-success/10 text-success">
      <Check className="size-3.5" />
      <AlertDescription className="text-[11.5px] text-success">
        {feedback.text}
      </AlertDescription>
    </Alert>
  ) : (
    <Alert variant="destructive">
      <AlertTriangle className="size-3.5" />
      <AlertDescription className="text-[11.5px]">
        {feedback.text}
      </AlertDescription>
    </Alert>
  );
}
