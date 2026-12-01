"use client";

import * as React from "react";
import { useState } from "react";
import { AlertTriangle, Check, Download, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { ASSISTANT_ADDON_ID } from "@/shared/addons";
import {
  activateAssistantAddon,
  useInstalledAddons,
} from "@/lib/addons/use-addon-slot";
import {
  clearModelApiKey,
  getModelApiKey,
  isLocalBaseUrl,
  setModelApiKey,
  useDesktopAiModels,
  writeDesktopAiConfig,
  type DesktopAiModelView,
} from "@/lib/addons/ai-models";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@logixzen/ui/components/ui/card";
import { Input } from "@logixzen/ui/components/ui/input";
import { Label } from "@logixzen/ui/components/ui/label";
import { Switch } from "@logixzen/ui/components/ui/switch";
import { errorMessage } from "@logixzen/ui/lib/utils";

interface ModelDraft {
  id: string;
  name: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  setAsDefault: boolean;
  isNew: boolean;
  hasExistingKey: boolean;
}

function createDraft(makeDefault: boolean): ModelDraft {
  return {
    id: `model-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    model: "",
    baseUrl: "",
    apiKey: "",
    setAsDefault: makeDefault,
    isNew: true,
    hasExistingKey: false,
  };
}

function draftFromView(view: DesktopAiModelView): ModelDraft {
  return {
    id: view.id,
    name: view.name,
    model: view.model,
    baseUrl: view.baseUrl,
    apiKey: "",
    setAsDefault: view.isDefault,
    isNew: false,
    hasExistingKey: view.hasKey,
  };
}

type Feedback = { ok: boolean; text: string };

export function AiAssistantSettings(): React.ReactElement {
  const addons = useInstalledAddons();
  const assistantAddon = addons.find((item) => item.id === ASSISTANT_ADDON_ID);
  const addonReady =
    assistantAddon !== undefined &&
    assistantAddon.enabled &&
    assistantAddon.state === "active";

  const { config, views, loaded, reload } = useDesktopAiModels();
  const [draft, setDraft] = useState<ModelDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const installOrEnable = async (): Promise<void> => {
    setInstalling(true);
    setFeedback(null);
    try {
      if (!(await activateAssistantAddon(assistantAddon))) return;
      await reload();
      if (config.models.length > 0) await writeDesktopAiConfig(config);
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setInstalling(false);
    }
  };

  const saveDraft = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!draft) return;
    const model = draft.model.trim();
    const baseUrl = draft.baseUrl.trim();
    if (model.length === 0 || baseUrl.length === 0) {
      setFeedback({ ok: false, text: "Enter a Base URL and model ID." });
      return;
    }
    const duplicate = views.some(
      (view) =>
        view.id !== draft.id &&
        view.baseUrl === baseUrl &&
        view.model === model,
    );
    if (duplicate) {
      setFeedback({ ok: false, text: "That endpoint and model are already added." });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      if (draft.apiKey.trim().length > 0) {
        await setModelApiKey(draft.id, draft.apiKey);
      }
      const name = draft.name.trim() || model;
      const profile = { id: draft.id, name, model, baseUrl };
      const models = draft.isNew
        ? [...config.models, profile]
        : config.models.map((item) => (item.id === profile.id ? profile : item));
      const defaultModelId = draft.setAsDefault
        ? profile.id
        : config.models.some((item) => item.id === config.defaultModelId)
          ? config.defaultModelId
          : profile.id;
      await writeDesktopAiConfig({ defaultModelId, models });
      await reload();
      setDraft(null);
      setFeedback({
        ok: true,
        text: draft.isNew ? `Added “${name}”.` : `Saved “${name}”.`,
      });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  const setDefault = async (view: DesktopAiModelView): Promise<void> => {
    setBusy(true);
    try {
      await writeDesktopAiConfig({ ...config, defaultModelId: view.id });
      await reload();
      setFeedback({ ok: true, text: `“${view.name}” is now the default model.` });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  const removeModel = async (view: DesktopAiModelView): Promise<void> => {
    setBusy(true);
    try {
      await clearModelApiKey(view.id);
      const models = config.models.filter((item) => item.id !== view.id);
      const defaultModelId =
        config.defaultModelId === view.id
          ? (models[0]?.id ?? "")
          : config.defaultModelId;
      await writeDesktopAiConfig({ defaultModelId, models });
      if (draft?.id === view.id) setDraft(null);
      await reload();
      setFeedback({ ok: true, text: `Removed “${view.name}”.` });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  const testModel = async (
    target: { id: string; name: string; model: string; baseUrl: string },
    apiKey?: string,
  ): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    if (!addonReady) {
      setFeedback({
        ok: false,
        text: "Install or enable the AI Assistant extension to test a connection.",
      });
      return;
    }
    if (target.model.trim().length === 0 || target.baseUrl.trim().length === 0) {
      setFeedback({ ok: false, text: "Enter a Base URL and model ID." });
      return;
    }
    setTestingId(target.id);
    setFeedback(null);
    try {
      const key = apiKey?.trim() || (await getModelApiKey(target.id)) || undefined;
      const result = (await api.invoke(ASSISTANT_ADDON_ID, "connection.test", {
        config: target,
        apiKey: key,
      })) as { ok: boolean; error?: string };
      setFeedback({
        ok: result.ok,
        text: result.ok
          ? `“${target.name}” connected.`
          : `“${target.name}”: ${result.error ?? "Connection failed."}`,
      });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setTestingId(null);
    }
  };

  const clearDraftKey = async (): Promise<void> => {
    if (!draft) return;
    setBusy(true);
    try {
      await clearModelApiKey(draft.id);
      setDraft({ ...draft, apiKey: "", hasExistingKey: false });
      await reload();
      setFeedback({ ok: true, text: "Cleared stored API key." });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {!addonReady ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface-alt px-4 py-3">
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-foreground">
              {assistantAddon
                ? "AI Assistant is disabled"
                : "AI Assistant extension is not installed"}
            </p>
            <p className="text-[11px] text-muted">
              Model profiles are saved locally and sync to the extension when it
              is active.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={installing}
            onClick={() => void installOrEnable()}
          >
            {installing ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : (
              <Download data-icon="inline-start" />
            )}
            {assistantAddon ? "Enable Assistant" : "Download & Install"}
          </Button>
        </div>
      ) : null}

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>AI models</CardTitle>
          <CardDescription>
            Add one or more endpoints. Each entry pairs a Base URL with a model ID
            and its own API key; the assistant uses whichever model you select in
            the chat toolbar.
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              size="sm"
              disabled={!loaded || busy}
              onClick={() => {
                setFeedback(null);
                setDraft(createDraft(views.length === 0));
              }}
            >
              <Plus data-icon="inline-start" />
              Add model
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {views.length === 0 ? (
            <div className="border border-border bg-surface-alt/40 px-4 py-6 text-center text-[12px] text-muted">
              No models yet. Add a Base URL, model ID, and API key to start.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-border border border-border">
              {views.map((view) => {
                const local = isLocalBaseUrl(view.baseUrl);
                return (
                  <div
                    key={view.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[12.5px] font-semibold text-foreground">
                          {view.name}
                        </span>
                        {view.isDefault ? (
                          <Badge variant="default" className="font-mono text-[10px]">
                            Default
                          </Badge>
                        ) : null}
                        <Badge
                          variant={view.hasKey || local ? "secondary" : "outline"}
                          className="font-mono text-[10px]"
                        >
                          {view.hasKey ? "Key saved" : local ? "Local" : "No key"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                        {view.model} · {view.baseUrl}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!view.isDefault ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => void setDefault(view)}
                        >
                          <Star data-icon="inline-start" />
                          Default
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busy || testingId !== null}
                        onClick={() => void testModel(view)}
                      >
                        {testingId === view.id ? (
                          <Loader2 data-icon="inline-start" className="animate-spin" />
                        ) : null}
                        {testingId === view.id ? "Testing" : "Test"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busy}
                        onClick={() => {
                          setFeedback(null);
                          setDraft(draftFromView(view));
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={busy}
                        aria-label={`Remove ${view.name}`}
                        className="text-muted hover:text-destructive"
                        onClick={() => void removeModel(view)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {draft ? (
            <form
              onSubmit={(event) => void saveDraft(event)}
              className="flex flex-col gap-3 border border-border bg-surface-alt/50 p-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <span className="text-[12.5px] font-semibold text-foreground">
                  {draft.isNew ? "Add model" : `Edit “${draft.name || draft.model}”`}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setDraft(null)}
                >
                  Cancel
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-model-name">Display name</Label>
                  <Input
                    id="ai-model-name"
                    value={draft.name}
                    placeholder="SQL assistant"
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value })
                    }
                    className="bg-surface text-[12px]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-model-id">Model ID</Label>
                  <Input
                    id="ai-model-id"
                    value={draft.model}
                    placeholder="gpt-4o-mini"
                    onChange={(event) =>
                      setDraft({ ...draft, model: event.target.value })
                    }
                    className="bg-surface font-mono text-[12px]"
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label htmlFor="ai-model-url">Base URL</Label>
                  <Input
                    id="ai-model-url"
                    value={draft.baseUrl}
                    placeholder="https://api.openai.com/v1"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) =>
                      setDraft({ ...draft, baseUrl: event.target.value })
                    }
                    className="bg-surface font-mono text-[12px]"
                  />
                  <p className="text-[10.5px] text-muted-dim">
                    HTTPS endpoint, or HTTP on localhost. The assistant appends the
                    provider path automatically.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ai-model-key">
                  API key
                  <span className="ml-1 font-normal text-muted-dim">
                    {draft.hasExistingKey
                      ? "stored in the OS keychain"
                      : isLocalBaseUrl(draft.baseUrl)
                        ? "optional for local endpoints"
                        : ""}
                  </span>
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="ai-model-key"
                    type="password"
                    autoComplete="off"
                    value={draft.apiKey}
                    placeholder={draft.hasExistingKey ? "Enter a new key to replace" : "Paste API key"}
                    onChange={(event) =>
                      setDraft({ ...draft, apiKey: event.target.value })
                    }
                    className="min-w-48 flex-1 bg-surface font-mono text-[12px]"
                  />
                  {draft.hasExistingKey ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      className="text-destructive hover:text-destructive"
                      onClick={() => void clearDraftKey()}
                    >
                      Clear key
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-foreground">
                  <Switch
                    checked={draft.setAsDefault}
                    onCheckedChange={(checked) =>
                      setDraft({ ...draft, setAsDefault: checked })
                    }
                  />
                  Use as default model
                </label>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      busy ||
                      testingId !== null ||
                      !addonReady ||
                      draft.model.trim().length === 0 ||
                      draft.baseUrl.trim().length === 0
                    }
                    onClick={() =>
                      void testModel(
                        {
                          id: draft.id,
                          name: draft.name.trim() || draft.model.trim(),
                          model: draft.model.trim(),
                          baseUrl: draft.baseUrl.trim(),
                        },
                        draft.apiKey,
                      )
                    }
                  >
                    {testingId === draft.id ? "Testing" : "Test connection"}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={busy || draft.model.trim().length === 0 || draft.baseUrl.trim().length === 0}
                  >
                    {busy ? (
                      <Loader2 data-icon="inline-start" className="animate-spin" />
                    ) : (
                      <Check data-icon="inline-start" />
                    )}
                    Save model
                  </Button>
                </div>
              </div>
            </form>
          ) : null}

          {feedback ? (
            <div
              className={
                feedback.ok
                  ? "flex items-center gap-2 border border-success/40 bg-success/10 px-3 py-2 text-[11.5px] text-success"
                  : "flex items-center gap-2 border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11.5px] text-destructive"
              }
            >
              {feedback.ok ? (
                <Check className="size-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="size-3.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
