"use client";

import * as React from "react";
import {
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Key,
  Link2,
  Loader2,
  Shield,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "./ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./ui/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Separator } from "./ui/separator";
import { Switch } from "./ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./ui/tooltip";

export type AiProvider = "openai" | "anthropic" | "openrouter" | "custom";

export interface AiPrivacySettings {
  sendSchemaOnly: boolean;
  sendHistory: boolean;
  sendProgress: boolean;
}

export interface AiConfigCardProps {
  provider: AiProvider;
  model: string;
  apiKey: string | null;
  baseUrl: string | null;
  privacySettings: AiPrivacySettings;
  storageNotice?: string;
  onProviderChange: (provider: AiProvider) => void;
  onModelChange: (model: string) => void;
  onApiKeySave: (key: string) => Promise<void>;
  onBaseUrlChange: (url: string) => void;
  onPrivacyChange: (settings: AiPrivacySettings) => void;
  onTestConnection: () => Promise<boolean>;
  onClearApiKey: () => Promise<void>;
}

const PROVIDERS: Array<{ value: AiProvider; label: string }> = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic" },
  { value: "openrouter", label: "OpenRouter" },
  { value: "custom", label: "Custom endpoint" },
];

export function AiConfigCard({
  provider,
  model,
  apiKey,
  baseUrl,
  privacySettings,
  storageNotice = "API key stored locally on this device.",
  onProviderChange,
  onModelChange,
  onApiKeySave,
  onBaseUrlChange,
  onPrivacyChange,
  onTestConnection,
  onClearApiKey,
}: AiConfigCardProps): React.ReactElement {
  const [showKey, setShowKey] = React.useState(false);
  const [testLoading, setTestLoading] = React.useState(false);
  const [testResult, setTestResult] = React.useState<"success" | "failed" | null>(
    null,
  );
  const [modelDraft, setModelDraft] = React.useState<string | null>(null);
  const [baseUrlDraft, setBaseUrlDraft] = React.useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = React.useState("");

  const modelValue = modelDraft ?? model;
  const baseUrlValue = baseUrlDraft ?? (baseUrl ?? "");

  const handleSaveApiKey = async (): Promise<void> => {
    if (!apiKeyInput.trim()) return;
    await onApiKeySave(apiKeyInput);
    setApiKeyInput("");
  };

  const handleTestConnection = async (): Promise<void> => {
    setTestLoading(true);
    setTestResult(null);
    const result = await onTestConnection();
    setTestResult(result ? "success" : "failed");
    setTestLoading(false);
  };

  const handleClearKey = async (): Promise<void> => {
    await onClearApiKey();
    setTestResult(null);
  };

  return (
    <Card>
      <CardHeader className="border-b border-border">
        <div className="flex items-center gap-2">
          <Bot className="size-4 text-primary" />
          <CardTitle>AI provider & credentials</CardTitle>
        </div>
        <CardDescription>
          Connect OpenAI, Anthropic, OpenRouter, or a custom OpenAI-compatible
          endpoint for hints and query explanations.
        </CardDescription>
        {testResult ? (
          <CardAction>
            <Badge
              variant={testResult === "success" ? "outline" : "destructive"}
              className={
                testResult === "success"
                  ? "border-success/40 bg-success/10 text-success"
                  : undefined
              }
            >
              {testResult === "success" ? (
                <>
                  <CheckCircle2 data-icon="inline-start" />
                  Connected
                </>
              ) : (
                <>
                  <XCircle data-icon="inline-start" />
                  Failed
                </>
              )}
            </Badge>
          </CardAction>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="ai-provider">Provider</FieldLabel>
            <Select
              value={provider}
              onValueChange={(value) => onProviderChange(value as AiProvider)}
            >
              <SelectTrigger id="ai-provider" className="w-full text-[12px]">
                <SelectValue placeholder="Select a provider" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {PROVIDERS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel htmlFor="ai-model">Model</FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="ai-model"
                value={modelValue}
                onChange={(event) => setModelDraft(event.target.value)}
                onBlur={() => {
                  onModelChange(modelValue);
                  setModelDraft(null);
                }}
                placeholder="gpt-4o-mini"
                className="font-mono text-[12px]"
              />
            </InputGroup>
          </Field>

          {provider === "custom" ? (
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="ai-base-url">
                <Link2 className="size-3" />
                Base URL
              </FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id="ai-base-url"
                  value={baseUrlValue}
                  onChange={(event) => setBaseUrlDraft(event.target.value)}
                  onBlur={() => {
                    onBaseUrlChange(baseUrlValue);
                    setBaseUrlDraft(null);
                  }}
                  placeholder="https://api.example.com/v1"
                  className="font-mono text-[12px]"
                />
              </InputGroup>
            </Field>
          ) : null}

          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="ai-api-key">
              <Key className="size-3" />
              API key
            </FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <InputGroup className="flex-1 min-w-44">
                <InputGroupInput
                  id="ai-api-key"
                  type={showKey ? "text" : "password"}
                  value={apiKeyInput}
                  onChange={(event) => setApiKeyInput(event.target.value)}
                  placeholder={apiKey ? "••••••••••••" : "sk-..."}
                  className="font-mono text-[12px]"
                />
                <InputGroupAddon align="inline-end">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <InputGroupButton
                        aria-label={showKey ? "Hide API key" : "Show API key"}
                        onClick={() => setShowKey((value) => !value)}
                      >
                        {showKey ? <EyeOff /> : <Eye />}
                      </InputGroupButton>
                    </TooltipTrigger>
                    <TooltipContent>
                      {showKey ? "Hide API key" : "Show API key"}
                    </TooltipContent>
                  </Tooltip>
                </InputGroupAddon>
              </InputGroup>

              <Button
                type="button"
                size="sm"
                onClick={() => void handleSaveApiKey()}
                disabled={!apiKeyInput.trim()}
              >
                Save key
              </Button>
              {apiKey ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleClearKey()}
                >
                  Clear
                </Button>
              ) : null}
            </div>
            {apiKey ? (
              <Alert className="mt-1 border-success/30 bg-success/5 py-1.5 text-[11px] text-success">
                <CheckCircle2 />
                <AlertDescription className="text-[11px] text-success">
                  {storageNotice}
                </AlertDescription>
              </Alert>
            ) : null}
          </Field>
        </FieldGroup>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleTestConnection()}
            disabled={testLoading || !apiKey}
          >
            {testLoading ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : null}
            Test connection
          </Button>
        </div>

        <Separator />

        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground">
            <Shield className="size-3.5 text-primary" />
            Context privacy controls
          </div>
          <FieldGroup className="gap-3">
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Send schema metadata only</FieldTitle>
                <FieldDescription>
                  Share table names and columns without exporting table rows.
                </FieldDescription>
              </FieldContent>
              <Switch
                aria-label="Send schema metadata only"
                checked={privacySettings.sendSchemaOnly}
                onCheckedChange={(checked) =>
                  onPrivacyChange({
                    ...privacySettings,
                    sendSchemaOnly: checked,
                  })
                }
              />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Include recent query history</FieldTitle>
                <FieldDescription>
                  Send previous SQL attempts to refine explanations.
                </FieldDescription>
              </FieldContent>
              <Switch
                aria-label="Include recent query history"
                checked={privacySettings.sendHistory}
                onCheckedChange={(checked) =>
                  onPrivacyChange({
                    ...privacySettings,
                    sendHistory: checked,
                  })
                }
              />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Include practice progress</FieldTitle>
                <FieldDescription>
                  Tailor hints based on solved topics and attempts.
                </FieldDescription>
              </FieldContent>
              <Switch
                aria-label="Include practice progress"
                checked={privacySettings.sendProgress}
                onCheckedChange={(checked) =>
                  onPrivacyChange({
                    ...privacySettings,
                    sendProgress: checked,
                  })
                }
              />
            </Field>
          </FieldGroup>
        </div>
      </CardContent>
    </Card>
  );
}
