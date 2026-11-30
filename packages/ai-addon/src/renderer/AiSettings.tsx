import * as React from "react";
import { useEffect, useState } from "react";
import type {
  AiConfigView,
  AiModelProfile,
  AiModelProfileView,
  AiProvider,
} from "../shared/types";
import { getAddonHost, invokeAi } from "./host";

const PROVIDER_DEFAULTS: Record<AiProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  openrouter: "openai/gpt-4o-mini",
  custom: "",
};

const EMPTY_CONFIG: AiConfigView = {
  provider: "openai",
  model: PROVIDER_DEFAULTS.openai,
  baseUrl: null,
  defaultModelId: "default",
  models: [
    {
      id: "default",
      name: PROVIDER_DEFAULTS.openai,
      provider: "openai",
      model: PROVIDER_DEFAULTS.openai,
      baseUrl: null,
    },
  ],
  modelViews: [
    {
      id: "default",
      name: PROVIDER_DEFAULTS.openai,
      provider: "openai",
      model: PROVIDER_DEFAULTS.openai,
      baseUrl: null,
      hasKey: false,
      isDefault: true,
    },
  ],
  privacySettings: {
    sendSchemaOnly: true,
    sendHistory: true,
    sendProgress: true,
  },
  hasKey: false,
};

interface ModelDraft {
  id: string;
  name: string;
  provider: AiProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  setAsDefault: boolean;
  isNew: boolean;
  hasExistingKey: boolean;
}

function makeDraftFromView(view: AiModelProfileView): ModelDraft {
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

function makeNewDraft(makeDefault: boolean): ModelDraft {
  return {
    id: `model-${Date.now().toString(36)}`,
    name: "",
    provider: "openai",
    model: PROVIDER_DEFAULTS.openai,
    baseUrl: "",
    apiKey: "",
    setAsDefault: makeDefault,
    isNew: true,
    hasExistingKey: false,
  };
}

export function AiSettingsSection(): React.ReactElement {
  const {
    Badge,
    Button,
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Input,
    Label,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Switch,
  } = getAddonHost().ui;
  const GroupComp = SelectGroup ?? React.Fragment;

  const [config, setConfig] = useState<AiConfigView>(EMPTY_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<ModelDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    void invokeAi<AiConfigView>("config.get")
      .then((res) => {
        setConfig(res);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const persistFullConfig = async (
    nextModels: AiModelProfile[],
    nextDefaultId: string,
    privacySettings = config.privacySettings,
    message?: string,
  ): Promise<AiConfigView | null> => {
    setSaving(true);
    setStatusMessage(null);
    try {
      const saved = await invokeAi<AiConfigView>("config.set", {
        defaultModelId: nextDefaultId,
        models: nextModels,
        privacySettings,
      });
      setConfig(saved);
      if (message) setStatusMessage(message);
      return saved;
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async (): Promise<void> => {
    if (!draft) return;
    setSaving(true);
    setStatusMessage(null);
    setTestResult(null);
    try {
      const cleanModel = draft.model.trim() || PROVIDER_DEFAULTS[draft.provider];
      const cleanName = draft.name.trim() || cleanModel || draft.provider.toUpperCase();
      const profile: AiModelProfile = {
        id: draft.id,
        name: cleanName,
        provider: draft.provider,
        model: cleanModel,
        baseUrl: draft.baseUrl.trim() || null,
      };
      if (draft.apiKey.trim().length > 0) {
        await invokeAi<{ hasKey: boolean }>("key.set", {
          apiKey: draft.apiKey.trim(),
          modelId: profile.id,
        });
      }
      const nextModels = draft.isNew
        ? [...config.models, profile]
        : config.models.map((item) => (item.id === profile.id ? profile : item));
      const nextDefaultId = draft.setAsDefault
        ? profile.id
        : config.defaultModelId || profile.id;

      const saved = await invokeAi<AiConfigView>("config.set", {
        defaultModelId: nextDefaultId,
        models: nextModels,
        privacySettings: config.privacySettings,
      });
      setConfig(saved);
      setDraft(null);
      setStatusMessage(
        draft.isNew ? `Added model "${cleanName}".` : `Updated model "${cleanName}".`,
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const handleClearDraftKey = async (): Promise<void> => {
    if (!draft) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      await invokeAi<{ hasKey: boolean }>("key.clear", { modelId: draft.id });
      setDraft({ ...draft, apiKey: "", hasExistingKey: false });
      const refreshed = await invokeAi<AiConfigView>("config.get");
      setConfig(refreshed);
      setStatusMessage("Cleared stored API key.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveModel = async (target: AiModelProfileView): Promise<void> => {
    const remaining = config.models.filter((item) => item.id !== target.id);
    const nextDefault =
      config.defaultModelId === target.id
        ? (remaining[0]?.id ?? "")
        : config.defaultModelId;
    if (draft?.id === target.id) setDraft(null);
    await persistFullConfig(
      remaining,
      nextDefault,
      config.privacySettings,
      `Removed "${target.name}".`,
    );
  };

  const handleSetDefault = async (target: AiModelProfileView): Promise<void> => {
    await persistFullConfig(
      config.models,
      target.id,
      config.privacySettings,
      `Default model set to "${target.name}".`,
    );
  };

  const handleTestDraft = async (): Promise<void> => {
    if (!draft) return;
    setTestingId(draft.id);
    setTestResult(null);
    try {
      const res = await invokeAi<{ ok: boolean; error?: string }>(
        "connection.test",
        {
          modelId: draft.isNew ? undefined : draft.id,
          config: {
            id: draft.id,
            name: draft.name.trim() || draft.model.trim(),
            provider: draft.provider,
            model: draft.model.trim(),
            baseUrl: draft.baseUrl.trim() || null,
          },
          apiKey: draft.apiKey.trim() || undefined,
        },
      );
      setTestResult({
        ok: res.ok,
        text: res.ok
          ? `Connected cleanly (${draft.model.trim() || draft.provider}).`
          : (res.error ?? "Connection test failed."),
      });
    } catch (error) {
      setTestResult({
        ok: false,
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleTestSavedModel = async (profile: AiModelProfileView): Promise<void> => {
    setTestingId(profile.id);
    setTestResult(null);
    try {
      const res = await invokeAi<{ ok: boolean; error?: string }>(
        "connection.test",
        { modelId: profile.id },
      );
      setTestResult({
        ok: res.ok,
        text: res.ok
          ? `"${profile.name}" connected cleanly.`
          : `"${profile.name}": ${res.error ?? "Connection test failed."}`,
      });
    } catch (error) {
      setTestResult({
        ok: false,
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTestingId(null);
    }
  };

  const draftBaseUrl = draft?.baseUrl.trim() ?? "";
  const isLocalDraft = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(
    draftBaseUrl,
  );

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>AI Assistant Models</CardTitle>
          <CardDescription>
            Configure one or more AI models, edit endpoints and keys, choose a
            default model, and switch between them inside the chat drawer.
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              size="sm"
              disabled={!loaded || saving}
              onClick={() => {
                setTestResult(null);
                setDraft(makeNewDraft(config.modelViews.length === 0));
              }}
            >
              Add model
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {config.modelViews.length === 0 ? (
            <div className="border border-dashed border-border bg-surface-alt/40 px-4 py-6 text-center text-[12px] text-muted">
              No models configured. Click Add model to connect OpenAI,
              Anthropic, OpenRouter, or a local endpoint.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-border border border-border">
              {config.modelViews.map((entry) => {
                const localEndpoint = Boolean(
                  entry.baseUrl &&
                    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(entry.baseUrl),
                );
                return (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12.5px] font-semibold text-foreground">
                          {entry.name}
                        </span>
                        <Badge variant="outline" className="font-mono text-[10px] uppercase">
                          {entry.provider}
                        </Badge>
                        {entry.isDefault ? (
                          <Badge variant="default" className="font-mono text-[10px]">
                            Default
                          </Badge>
                        ) : null}
                        <Badge
                          variant={
                            entry.hasKey || localEndpoint ? "secondary" : "outline"
                          }
                          className="font-mono text-[10px]"
                        >
                          {entry.hasKey
                            ? "Key saved"
                            : localEndpoint
                              ? "Local"
                              : "No key"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                        {entry.model}
                        {entry.baseUrl ? ` · ${entry.baseUrl}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!entry.isDefault ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={saving}
                          onClick={() => void handleSetDefault(entry)}
                        >
                          Set default
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={saving || testingId === entry.id}
                        onClick={() => void handleTestSavedModel(entry)}
                      >
                        {testingId === entry.id ? "Testing…" : "Test"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={saving}
                        onClick={() => {
                          setTestResult(null);
                          setDraft(makeDraftFromView(entry));
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={saving}
                        onClick={() => void handleRemoveModel(entry)}
                        className="text-destructive hover:text-destructive"
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {draft ? (
            <div className="flex flex-col gap-3 border border-border bg-surface-alt/40 p-4">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <span className="text-[12.5px] font-semibold text-foreground">
                  {draft.isNew ? "New model profile" : `Edit "${draft.name}"`}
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
                  <Label htmlFor="ai-draft-name">Display name</Label>
                  <Input
                    id="ai-draft-name"
                    value={draft.name}
                    placeholder="e.g. Fast SQL Helper"
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                    className="text-[12.5px]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-draft-provider">Provider</Label>
                  <Select
                    value={draft.provider}
                    onValueChange={(next: string) => {
                      const nextProvider = next as AiProvider;
                      const currentWasDefault =
                        draft.model.trim() === "" ||
                        Object.values(PROVIDER_DEFAULTS).includes(draft.model);
                      setDraft({
                        ...draft,
                        provider: nextProvider,
                        model: currentWasDefault
                          ? PROVIDER_DEFAULTS[nextProvider]
                          : draft.model,
                      });
                    }}
                  >
                    <SelectTrigger id="ai-draft-provider" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <GroupComp>
                        <SelectItem value="openai">OpenAI</SelectItem>
                        <SelectItem value="anthropic">Anthropic</SelectItem>
                        <SelectItem value="openrouter">OpenRouter</SelectItem>
                        <SelectItem value="custom">Custom OpenAI Base URL</SelectItem>
                      </GroupComp>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-draft-model">Model ID</Label>
                  <Input
                    id="ai-draft-model"
                    value={draft.model}
                    placeholder={PROVIDER_DEFAULTS[draft.provider] || "llama3.2"}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setDraft({ ...draft, model: e.target.value })
                    }
                    className="font-mono text-[12.5px]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-draft-baseurl">
                    Base URL{" "}
                    <span className="font-normal text-muted-dim">
                      {draft.provider === "custom" ? "(required)" : "(optional)"}
                    </span>
                  </Label>
                  <Input
                    id="ai-draft-baseurl"
                    value={draft.baseUrl}
                    placeholder={
                      draft.provider === "custom"
                        ? "http://localhost:11434/v1/chat/completions"
                        : "Leave blank for official endpoint"
                    }
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setDraft({ ...draft, baseUrl: e.target.value })
                    }
                    className="font-mono text-[12px]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ai-draft-key">
                  API Key{" "}
                  <span className="font-normal text-muted-dim">
                    {draft.hasExistingKey
                      ? "(saved — enter a new key to replace)"
                      : isLocalDraft
                        ? "(optional for localhost)"
                        : ""}
                  </span>
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="ai-draft-key"
                    type="password"
                    value={draft.apiKey}
                    placeholder={
                      draft.hasExistingKey
                        ? "••••••••••••••••••••"
                        : "Paste secret key…"
                    }
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setDraft({ ...draft, apiKey: e.target.value })
                    }
                    className="min-w-48 flex-1 font-mono text-[12px]"
                  />
                  {draft.hasExistingKey ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={saving}
                      onClick={() => void handleClearDraftKey()}
                      className="text-destructive hover:text-destructive"
                    >
                      Clear key
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-foreground">
                  <Switch
                    checked={draft.setAsDefault}
                    onCheckedChange={(checked: boolean) =>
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
                    disabled={saving || testingId !== null}
                    onClick={() => void handleTestDraft()}
                  >
                    {testingId === draft.id ? "Testing…" : "Test connection"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving || draft.model.trim().length === 0}
                    onClick={() => void handleSaveDraft()}
                  >
                    {saving ? "Saving…" : "Save model"}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {testResult !== null ? (
            <p
              className={
                testResult.ok
                  ? "border border-success/40 bg-success/10 px-3 py-2 text-[11.5px] text-success"
                  : "border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11.5px] text-destructive"
              }
            >
              {testResult.text}
            </p>
          ) : null}

          {statusMessage !== null ? (
            <p className="text-[11.5px] text-muted">{statusMessage}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Context Privacy Controls</CardTitle>
          <CardDescription>
            Choose which read-only workspace tools the agent may query during a
            chat turn.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y divide-border p-0">
          <PrivacyToggleRow
            label="Include schema context"
            description="Allow listing tables and inspecting column/foreign-key definitions."
            checked={config.privacySettings.sendSchemaOnly}
            disabled={saving}
            SwitchComp={Switch}
            onChange={(checked) =>
              void persistFullConfig(config.models, config.defaultModelId, {
                ...config.privacySettings,
                sendSchemaOnly: checked,
              })
            }
          />
          <PrivacyToggleRow
            label="Include recent query history"
            description="Allow reading the last 5 SQL statements executed in Editor."
            checked={config.privacySettings.sendHistory}
            disabled={saving}
            SwitchComp={Switch}
            onChange={(checked) =>
              void persistFullConfig(config.models, config.defaultModelId, {
                ...config.privacySettings,
                sendHistory: checked,
              })
            }
          />
          <PrivacyToggleRow
            label="Include progress summary"
            description="Allow reading solved count, points, and streak on Practice."
            checked={config.privacySettings.sendProgress}
            disabled={saving}
            SwitchComp={Switch}
            onChange={(checked) =>
              void persistFullConfig(config.models, config.defaultModelId, {
                ...config.privacySettings,
                sendProgress: checked,
              })
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}

function PrivacyToggleRow({
  label,
  description,
  checked,
  disabled,
  SwitchComp,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  SwitchComp: React.ComponentType<Record<string, unknown>>;
  onChange: (checked: boolean) => void;
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-foreground">{label}</div>
        <div className="text-[11px] text-muted">{description}</div>
      </div>
      <SwitchComp
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onCheckedChange={onChange}
      />
    </div>
  );
}
