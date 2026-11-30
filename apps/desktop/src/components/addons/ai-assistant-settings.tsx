"use client";

import * as React from "react";
import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { ASSISTANT_ADDON_ID } from "@/shared/addons";
import { useInstalledAddons } from "@/lib/addons/use-addon-slot";
import { setInstalledAddonsSnapshot } from "@/lib/addons/registry";
import { OFFICIAL_ASSISTANT_URL } from "@/components/addons/optional-addons-section";
import {
  clearModelApiKey,
  getModelApiKey,
  isLocalBaseUrl,
  PROVIDER_DEFAULT_MODELS,
  setModelApiKey,
  useDesktopAiModels,
  writeDesktopAiConfig,
  type DesktopAiConfig,
  type DesktopAiModel,
  type DesktopAiModelView,
  type DesktopAiProvider,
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import { Switch } from "@logixzen/ui/components/ui/switch";
import { errorMessage } from "@logixzen/ui/lib/utils";

interface ModelDraft {
  id: string;
  name: string;
  provider: DesktopAiProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  setAsDefault: boolean;
  isNew: boolean;
  hasExistingKey: boolean;
}

interface PresetOption {
  label: string;
  name: string;
  provider: DesktopAiProvider;
  model: string;
  baseUrl: string;
}

const PRESETS: PresetOption[] = [
  {
    label: "OpenAI",
    name: "GPT-4o Mini",
    provider: "openai",
    model: "gpt-4o-mini",
    baseUrl: "",
  },
  {
    label: "Anthropic",
    name: "Claude 3.5 Sonnet",
    provider: "anthropic",
    model: "claude-3-5-sonnet-latest",
    baseUrl: "",
  },
  {
    label: "Gemini",
    name: "Gemini 2.5 Flash",
    provider: "custom",
    model: "gemini-2.5-flash",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  },
  {
    label: "OpenRouter",
    name: "OpenRouter GPT-4o Mini",
    provider: "openrouter",
    model: "openai/gpt-4o-mini",
    baseUrl: "",
  },
  {
    label: "Ollama",
    name: "Ollama Llama 3.2",
    provider: "custom",
    model: "llama3.2",
    baseUrl: "http://localhost:11434/v1/chat/completions",
  },
];

function createEmptyDraft(makeDefault: boolean): ModelDraft {
  return {
    id: `model-${Date.now().toString(36)}`,
    name: "",
    provider: "openai",
    model: PROVIDER_DEFAULT_MODELS.openai,
    baseUrl: "",
    apiKey: "",
    setAsDefault: makeDefault,
    isNew: true,
    hasExistingKey: false,
  };
}

function createDraftFromModel(view: DesktopAiModelView): ModelDraft {
  return {
    id: view.id,
    name: view.name,
    provider: view.provider,
    model: view.model,
    baseUrl: view.baseUrl ?? "",
    apiKey: "",
    setAsDefault: view.isDefault,
    isNew: false,
    hasExistingKey: view.hasKey,
  };
}

export function AiAssistantSettings(): React.ReactElement {
  const addons = useInstalledAddons();
  const assistantAddon = addons.find((item) => item.id === ASSISTANT_ADDON_ID);
  const addonReady =
    assistantAddon !== undefined &&
    assistantAddon.enabled &&
    assistantAddon.state === "active";

  const { config, views, loaded, reload } = useDesktopAiModels();
  const [draft, setDraft] = useState<ModelDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [installingAddon, setInstallingAddon] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const handleInstallOrEnableAddon = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setInstallingAddon(true);
    setFeedback(null);
    try {
      if (assistantAddon && !assistantAddon.enabled) {
        await api.enable(assistantAddon.id);
      } else {
        await api.installFromUrl(OFFICIAL_ASSISTANT_URL);
      }
      setInstalledAddonsSnapshot(await api.list());
      await reload();
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setInstallingAddon(false);
    }
  };

  const handleSaveDraft = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!draft) return;
    const cleanModel =
      draft.model.trim() || PROVIDER_DEFAULT_MODELS[draft.provider];
    if (!cleanModel) {
      setFeedback({ ok: false, text: "Enter a model ID." });
      return;
    }
    const cleanBaseUrl = draft.baseUrl.trim() || null;
    if (draft.provider === "custom" && !cleanBaseUrl) {
      setFeedback({
        ok: false,
        text: "Custom provider requires a Base URL.",
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const cleanName = draft.name.trim() || cleanModel;
      const profile: DesktopAiModel = {
        id: draft.id,
        name: cleanName,
        provider: draft.provider,
        model: cleanModel,
        baseUrl: cleanBaseUrl,
      };
      if (draft.apiKey.trim().length > 0) {
        await setModelApiKey(profile.id, draft.apiKey);
      }
      const nextModels = draft.isNew
        ? [...config.models, profile]
        : config.models.map((item) => (item.id === profile.id ? profile : item));
      const nextDefaultId = draft.setAsDefault
        ? profile.id
        : config.defaultModelId || profile.id;
      const nextConfig: DesktopAiConfig = {
        defaultModelId: nextDefaultId,
        models: nextModels,
        privacySettings: config.privacySettings,
      };
      await writeDesktopAiConfig(nextConfig);
      await reload();
      setDraft(null);
      setFeedback({
        ok: true,
        text: draft.isNew
          ? `Added model "${cleanName}".`
          : `Saved changes to "${cleanName}".`,
      });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (view: DesktopAiModelView): Promise<void> => {
    setSaving(true);
    setFeedback(null);
    try {
      await writeDesktopAiConfig({
        ...config,
        defaultModelId: view.id,
      });
      await reload();
      setFeedback({
        ok: true,
        text: `"${view.name}" is now your default chat model.`,
      });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveModel = async (view: DesktopAiModelView): Promise<void> => {
    setSaving(true);
    setFeedback(null);
    try {
      await clearModelApiKey(view.id);
      const remaining = config.models.filter((item) => item.id !== view.id);
      const nextDefault =
        config.defaultModelId === view.id
          ? (remaining[0]?.id ?? "")
          : config.defaultModelId;
      await writeDesktopAiConfig({
        ...config,
        defaultModelId: nextDefault,
        models: remaining,
      });
      if (draft?.id === view.id) setDraft(null);
      await reload();
      setFeedback({ ok: true, text: `Removed model "${view.name}".` });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setSaving(false);
    }
  };

  const handleTestModel = async (
    target: {
      id: string;
      name: string;
      provider: DesktopAiProvider;
      model: string;
      baseUrl: string | null;
    },
    overrideKey?: string,
  ): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api || !addonReady) {
      setFeedback({
        ok: false,
        text: "Install or enable the AI Assistant runtime first to test live connections.",
      });
      return;
    }
    setTestingId(target.id);
    setFeedback(null);
    try {
      const key = overrideKey?.trim() || (await getModelApiKey(target.id)) || undefined;
      const result = (await api.invoke(ASSISTANT_ADDON_ID, "connection.test", {
        modelId: target.id,
        config: target,
        apiKey: key,
      })) as { ok: boolean; error?: string };
      setFeedback({
        ok: result.ok,
        text: result.ok
          ? `"${target.name}" connected cleanly.`
          : `"${target.name}": ${result.error ?? "Connection failed."}`,
      });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {!addonReady ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface-alt px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Sparkles className="size-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-foreground">
                {assistantAddon
                  ? "AI Assistant is disabled"
                  : "AI Assistant runtime is not installed"}
              </p>
              <p className="text-[11px] text-muted">
                You can configure your models here and install the assistant
                runtime to start chatting.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={installingAddon}
            onClick={() => void handleInstallOrEnableAddon()}
          >
            {installingAddon ? (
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
          <CardTitle>AI Models</CardTitle>
          <CardDescription>
            Add multiple AI models, configure API keys, set a default model, and
            switch between them inside the chat drawer.
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              size="sm"
              disabled={!loaded || saving}
              onClick={() => {
                setFeedback(null);
                setDraft(createEmptyDraft(views.length === 0));
              }}
            >
              <Plus data-icon="inline-start" />
              Add model
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {views.length === 0 ? (
            <div className="border border-dashed border-border bg-surface-alt/40 px-4 py-6 text-center text-[12px] text-muted">
              No AI models added yet. Click Add model to connect OpenAI,
              Anthropic, Gemini, OpenRouter, or Ollama.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-border border border-border">
              {views.map((view) => {
                const local = isLocalBaseUrl(view.baseUrl);
                return (
                  <div
                    key={view.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-surface px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12.5px] font-semibold text-foreground">
                          {view.name}
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] uppercase"
                        >
                          {view.provider}
                        </Badge>
                        {view.isDefault ? (
                          <Badge
                            variant="default"
                            className="font-mono text-[10px]"
                          >
                            Default
                          </Badge>
                        ) : null}
                        <Badge
                          variant={
                            view.hasKey || local ? "secondary" : "outline"
                          }
                          className="font-mono text-[10px]"
                        >
                          {view.hasKey
                            ? "Key saved"
                            : local
                              ? "Localhost"
                              : "No key"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                        {view.model}
                        {view.baseUrl ? ` · ${view.baseUrl}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!view.isDefault ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={saving}
                          onClick={() => void handleSetDefault(view)}
                        >
                          <Star data-icon="inline-start" />
                          Set default
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={saving || testingId === view.id}
                        onClick={() => void handleTestModel(view)}
                      >
                        {testingId === view.id ? (
                          <Loader2 data-icon="inline-start" className="animate-spin" />
                        ) : null}
                        {testingId === view.id ? "Testing…" : "Test"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={saving}
                        onClick={() => {
                          setFeedback(null);
                          setDraft(createDraftFromModel(view));
                        }}
                      >
                        <Pencil data-icon="inline-start" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={saving}
                        onClick={() => void handleRemoveModel(view)}
                        className="text-destructive hover:text-destructive"
                        aria-label={`Remove ${view.name}`}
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
              onSubmit={(event) => void handleSaveDraft(event)}
              className="flex flex-col gap-3 border border-border bg-surface-alt/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <span className="text-[12.5px] font-semibold text-foreground">
                  {draft.isNew ? "Add AI model" : `Edit "${draft.name || draft.model}"`}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          name: preset.name,
                          provider: preset.provider,
                          model: preset.model,
                          baseUrl: preset.baseUrl,
                        })
                      }
                      className="border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-primary/50 hover:text-foreground"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-model-name">Display name</Label>
                  <Input
                    id="ai-model-name"
                    value={draft.name}
                    placeholder="e.g. GPT-4o Mini or Local Llama"
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value })
                    }
                    className="bg-surface text-[12px]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-model-provider">Provider protocol</Label>
                  <Select
                    value={draft.provider}
                    onValueChange={(next) => {
                      const nextProvider = next as DesktopAiProvider;
                      const wasDefault =
                        draft.model.trim() === "" ||
                        Object.values(PROVIDER_DEFAULT_MODELS).includes(draft.model);
                      setDraft({
                        ...draft,
                        provider: nextProvider,
                        model: wasDefault
                          ? PROVIDER_DEFAULT_MODELS[nextProvider]
                          : draft.model,
                      });
                    }}
                  >
                    <SelectTrigger
                      id="ai-model-provider"
                      className="w-full bg-surface text-[12px]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="openai">OpenAI</SelectItem>
                        <SelectItem value="anthropic">Anthropic</SelectItem>
                        <SelectItem value="openrouter">OpenRouter</SelectItem>
                        <SelectItem value="custom">Custom OpenAI Base URL</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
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

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-model-url">
                    Base URL{" "}
                    <span className="font-normal text-muted-dim">
                      {draft.provider === "custom" ? "(required)" : "(optional)"}
                    </span>
                  </Label>
                  <Input
                    id="ai-model-url"
                    value={draft.baseUrl}
                    placeholder={
                      draft.provider === "custom"
                        ? "https://... or http://localhost:11434/v1/chat/completions"
                        : "Official endpoint"
                    }
                    onChange={(event) =>
                      setDraft({ ...draft, baseUrl: event.target.value })
                    }
                    className="bg-surface font-mono text-[12px]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ai-model-key">
                  API Key{" "}
                  <span className="font-normal text-muted-dim">
                    {draft.hasExistingKey
                      ? "(saved in OS keychain — enter new key to replace)"
                      : isLocalBaseUrl(draft.baseUrl)
                        ? "(optional for localhost)"
                        : ""}
                  </span>
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="ai-model-key"
                    type="password"
                    value={draft.apiKey}
                    placeholder={
                      draft.hasExistingKey
                        ? "••••••••••••••••••••"
                        : "Paste API key…"
                    }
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
                      disabled={saving}
                      onClick={() => {
                        void clearModelApiKey(draft.id).then(() =>
                          setDraft({
                            ...draft,
                            apiKey: "",
                            hasExistingKey: false,
                          }),
                        );
                      }}
                      className="text-destructive hover:text-destructive"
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
                  Set as default model
                </label>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDraft(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving || testingId !== null || !addonReady}
                    onClick={() =>
                      void handleTestModel(
                        {
                          id: draft.id,
                          name: draft.name.trim() || draft.model.trim(),
                          provider: draft.provider,
                          model: draft.model.trim(),
                          baseUrl: draft.baseUrl.trim() || null,
                        },
                        draft.apiKey,
                      )
                    }
                  >
                    {testingId === draft.id ? "Testing…" : "Test connection"}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving || draft.model.trim().length === 0}
                  >
                    {saving ? (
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

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Context Privacy Controls</CardTitle>
          <CardDescription>
            Choose what workspace context the assistant may access during chat.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y divide-border p-0">
          <PrivacyRow
            label="Include schema context"
            description="Allow reading table names, columns, and foreign-key definitions."
            checked={config.privacySettings.sendSchemaOnly}
            disabled={saving}
            onChange={(checked) => {
              void writeDesktopAiConfig({
                ...config,
                privacySettings: {
                  ...config.privacySettings,
                  sendSchemaOnly: checked,
                },
              });
            }}
          />
          <PrivacyRow
            label="Include recent query history"
            description="Allow reading recent SQL statements executed in Editor."
            checked={config.privacySettings.sendHistory}
            disabled={saving}
            onChange={(checked) => {
              void writeDesktopAiConfig({
                ...config,
                privacySettings: {
                  ...config.privacySettings,
                  sendHistory: checked,
                },
              });
            }}
          />
          <PrivacyRow
            label="Include progress summary"
            description="Allow reading solved count, points, and streak on Practice."
            checked={config.privacySettings.sendProgress}
            disabled={saving}
            onChange={(checked) => {
              void writeDesktopAiConfig({
                ...config,
                privacySettings: {
                  ...config.privacySettings,
                  sendProgress: checked,
                },
              });
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function PrivacyRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-foreground">{label}</div>
        <div className="text-[11px] text-muted">{description}</div>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onCheckedChange={onChange}
      />
    </div>
  );
}
