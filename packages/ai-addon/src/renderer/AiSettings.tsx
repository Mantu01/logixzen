import * as React from "react";
import { useEffect, useState } from "react";
import type { AiConfigView, AiProvider } from "../shared/types";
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
  privacySettings: {
    sendSchemaOnly: true,
    sendHistory: true,
    sendProgress: true,
  },
  hasKey: false,
};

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
    SelectItem,
    SelectTrigger,
    SelectValue,
    Separator,
    Switch,
  } = getAddonHost().ui;

  const [config, setConfig] = useState<AiConfigView>(EMPTY_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [baseUrlDraft, setBaseUrlDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    void invokeAi<AiConfigView>("config.get")
      .then((res) => {
        setConfig(res);
        setBaseUrlDraft(res.baseUrl ?? "");
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const persistConfig = async (next: AiConfigView): Promise<AiConfigView | null> => {
    setSaving(true);
    setStatusMessage(null);
    try {
      let hasKey = next.hasKey;
      if (apiKeyDraft.trim().length > 0) {
        await invokeAi<{ hasKey: boolean }>("key.set", { apiKey: apiKeyDraft.trim() });
        setApiKeyDraft("");
        hasKey = true;
      }
      const saved = await invokeAi<AiConfigView>("config.set", {
        provider: next.provider,
        model: next.model,
        baseUrl: next.baseUrl,
        privacySettings: next.privacySettings,
      });
      const updated = { ...saved, hasKey: saved.hasKey || hasKey };
      setConfig(updated);
      setBaseUrlDraft(updated.baseUrl ?? "");
      setStatusMessage(hasKey && apiKeyDraft.trim().length > 0 ? "Saved settings and API key." : "Saved assistant settings.");
      return updated;
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveKey = async (): Promise<void> => {
    if (apiKeyDraft.trim().length === 0) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      await invokeAi<{ hasKey: boolean }>("key.set", { apiKey: apiKeyDraft });
      setApiKeyDraft("");
      setConfig((prev) => ({ ...prev, hasKey: true }));
      setStatusMessage("API key stored in encrypted system keychain.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (): Promise<void> => {
    setSaving(true);
    setStatusMessage(null);
    try {
      await invokeAi<{ hasKey: boolean }>("key.clear");
      setConfig((prev) => ({ ...prev, hasKey: false }));
      setTestResult(null);
      setStatusMessage("Stored API key cleared.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (): Promise<void> => {
    setTesting(true);
    setTestResult(null);
    try {
      const candidate: AiConfigView = {
        ...config,
        baseUrl: baseUrlDraft.trim() || null,
      };
      const result = await invokeAi<{ ok: boolean; error?: string }>(
        "connection.test",
        {
          config: candidate,
          apiKey: apiKeyDraft.trim() || undefined,
        },
      );
      setTestResult({
        ok: result.ok,
        text: result.ok ? "Connected" : (result.error ?? "Connection failed."),
      });
    } catch (error) {
      setTestResult({
        ok: false,
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTesting(false);
    }
  };

  const showBaseUrl =
    config.provider === "openai" ||
    config.provider === "custom" ||
    config.provider === "anthropic" ||
    config.provider === "openrouter";

  if (!loaded) {
    return (
      <div className="border border-border bg-surface p-4 font-mono text-[11px] text-muted">
        Loading assistant configuration…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>AI Provider & Credentials</CardTitle>
          <CardDescription>
            Bring your own API key and Base URL. Credentials remain isolated
            in OS encrypted storage inside the main process.
          </CardDescription>
          <CardAction>
            <Badge
              variant={config.hasKey ? "default" : "outline"}
              className="font-mono text-[10px]"
            >
              {config.hasKey ? "Key configured" : "No key stored"}
            </Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-provider-select">Provider</Label>
              <Select
                value={config.provider}
                onValueChange={(next: string) => {
                  const provider = next as AiProvider;
                  const nextModel =
                    config.model.trim() === "" ||
                    Object.values(PROVIDER_DEFAULTS).includes(config.model)
                      ? PROVIDER_DEFAULTS[provider]
                      : config.model;
                  const updated: AiConfigView = {
                    ...config,
                    provider,
                    model: nextModel,
                    baseUrl: provider === "custom" ? baseUrlDraft.trim() || null : config.baseUrl,
                  };
                  setConfig(updated);
                }}
              >
                <SelectTrigger id="ai-provider-select" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="openai">OpenAI</SelectItem>
                  <SelectItem value="anthropic">Anthropic</SelectItem>
                  <SelectItem value="openrouter">OpenRouter</SelectItem>
                  <SelectItem value="custom">Custom (OpenAI-compatible)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-model-input">Model</Label>
              <Input
                id="ai-model-input"
                value={config.model}
                placeholder={PROVIDER_DEFAULTS[config.provider] || "llama3.2"}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setConfig((prev) => ({ ...prev, model: e.target.value }))
                }
              />
            </div>
          </div>

          {showBaseUrl ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-base-url-input">
                Base URL{" "}
                {config.provider === "custom" ? "(required)" : "(optional override)"}
              </Label>
              <Input
                id="ai-base-url-input"
                value={baseUrlDraft}
                placeholder={
                  config.provider === "openai"
                    ? "https://api.openai.com/v1"
                    : config.provider === "anthropic"
                      ? "https://api.anthropic.com/v1"
                      : config.provider === "openrouter"
                        ? "https://openrouter.ai/api/v1"
                        : "http://localhost:11434/v1"
                }
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setBaseUrlDraft(e.target.value)
                }
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={saving}
              onClick={() =>
                void persistConfig({
                  ...config,
                  baseUrl: baseUrlDraft.trim() || null,
                })
              }
            >
              Save settings
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={testing || saving}
              onClick={() => void handleTest()}
            >
              {testing ? "Testing…" : "Test connection"}
            </Button>
            {testResult !== null ? (
              <Badge
                variant={testResult.ok ? "default" : "destructive"}
                className="font-mono text-[10px]"
              >
                {testResult.text}
              </Badge>
            ) : null}
          </div>

          <Separator />

          <div className="flex flex-col gap-2">
            <Label htmlFor="ai-api-key-input">API Key</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="ai-api-key-input"
                type="password"
                autoComplete="off"
                value={apiKeyDraft}
                placeholder={
                  config.hasKey
                    ? "•••••••••••••••• (stored cleanly — enter to replace)"
                    : "sk-..."
                }
                className="min-w-0 flex-1"
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setApiKeyDraft(e.target.value)
                }
              />
              <Button
                variant="outline"
                size="sm"
                disabled={saving || apiKeyDraft.trim().length === 0}
                onClick={() => void handleSaveKey()}
              >
                Save key
              </Button>
              {config.hasKey ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleClearKey()}
                >
                  Clear key
                </Button>
              ) : null}
            </div>
          </div>

          {statusMessage !== null ? (
            <p className="font-mono text-[11px] text-muted">{statusMessage}</p>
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
              void persistConfig({
                ...config,
                privacySettings: {
                  ...config.privacySettings,
                  sendSchemaOnly: checked,
                },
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
              void persistConfig({
                ...config,
                privacySettings: {
                  ...config.privacySettings,
                  sendHistory: checked,
                },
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
              void persistConfig({
                ...config,
                privacySettings: {
                  ...config.privacySettings,
                  sendProgress: checked,
                },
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
