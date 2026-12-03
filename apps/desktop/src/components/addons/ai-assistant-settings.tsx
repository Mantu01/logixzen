"use client";

import { useState, type ReactElement } from "react";
import { Check, Download, Loader2, Plus, RotateCcw, Star, Trash2 } from "lucide-react";
import { DEFAULT_SYSTEM_PROMPT, createAiId, isLocalBaseUrl } from "@/lib/addons/ai-models";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@logixzen/ui/components/ui/accordion";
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
import { Field, FieldLabel } from "@logixzen/ui/components/ui/field";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import {
  FeedbackBanner,
  ModelDraftForm,
  ProviderDraftForm,
} from "./ai-provider-forms";
import {
  createProviderDraft,
  editProviderDraft,
  useAiProviderSettings,
} from "./use-ai-provider-settings";

export function AiAssistantSettings(): ReactElement {
  const {
    assistantAddon,
    addonReady,
    config,
    providers,
    loaded,
    providerDraft,
    setProviderDraft,
    modelDraft,
    setModelDraft,
    promptText,
    promptDirty,
    setPromptDraft,
    promptFeedback,
    busy,
    installing,
    testingId,
    feedback,
    setFeedback,
    installOrEnable,
    saveProviderDraft,
    removeProvider,
    clearProviderDraftKey,
    saveModelDraft,
    setDefaultModel,
    removeModel,
    testModel,
    saveSystemPrompt,
  } = useAiProviderSettings();

  const [expandedProviders, setExpandedProviders] = useState<string[] | null>(null);
  const openProviders =
    expandedProviders ?? (providers[0] ? [providers[0].id] : []);

  return (
    <div className="flex flex-col gap-4">
      {!addonReady ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface-alt px-4 py-3">
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-foreground">
              {assistantAddon ? "AI Assistant is disabled" : "AI Assistant extension is not installed"}
            </p>
            <p className="text-[11px] text-muted">
              AI providers and prompts are saved locally and sync to the extension when it is active.
            </p>
          </div>
          <Button type="button" size="sm" disabled={installing} onClick={() => void installOrEnable()}>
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
          <CardTitle>AI Providers</CardTitle>
          <CardDescription>
            Configure AI providers with a Base URL and API key, then add multiple named models
            under each provider. Switch between any model in the chat toolbar.
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              size="sm"
              disabled={!loaded || busy}
              onClick={() => {
                setFeedback(null);
                setModelDraft(null);
                setProviderDraft(createProviderDraft());
              }}
            >
              <Plus data-icon="inline-start" />
              Add provider
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {providers.length === 0 ? (
            <div className="border border-border bg-surface-alt/40 px-4 py-6 text-center text-[12px] text-muted">
              No AI providers yet. Add a provider, Base URL, API key, and model ID to start.
            </div>
          ) : (
            <Accordion
              type="multiple"
              value={openProviders}
              onValueChange={setExpandedProviders}
              className="flex flex-col gap-2"
            >
              {providers.map((provider) => {
                const local = isLocalBaseUrl(provider.baseUrl);
                return (
                  <AccordionItem
                    key={provider.id}
                    value={provider.id}
                    className="border border-border bg-surface last:border-b"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-surface-alt/50 pr-3">
                      <AccordionTrigger className="min-w-0 flex-1 px-3.5 py-2.5 hover:no-underline">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-[12.5px] font-semibold text-foreground">
                              {provider.name}
                            </span>
                            <Badge
                              variant={provider.hasKey || local ? "secondary" : "outline"}
                              className="font-mono text-[10px]"
                            >
                              {provider.hasKey ? "Key saved" : local ? "Local" : "No key"}
                            </Badge>
                            <span className="numeric font-mono text-[10px] text-muted-dim">
                              {provider.models.length}{" "}
                              {provider.models.length === 1 ? "model" : "models"}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                            {provider.baseUrl}
                          </p>
                        </div>
                      </AccordionTrigger>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 py-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => {
                            setFeedback(null);
                            setProviderDraft(null);
                            setExpandedProviders((prev) => {
                              const base = prev ?? [];
                              return base.includes(provider.id)
                                ? base
                                : [...base, provider.id];
                            });
                            setModelDraft({
                              providerId: provider.id,
                              id: createAiId("model"),
                              name: "",
                              model: "",
                              setAsDefault: config.defaultModelId === "",
                              isNew: true,
                            });
                          }}
                        >
                          <Plus data-icon="inline-start" />
                          Add model
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => {
                            setFeedback(null);
                            setModelDraft(null);
                            setProviderDraft(editProviderDraft(provider));
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={busy}
                          aria-label={`Remove provider ${provider.name}`}
                          className="text-muted hover:text-destructive"
                          onClick={() => void removeProvider(provider)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>

                    <AccordionContent className="border-t border-border pb-0">
                      {provider.models.length === 0 ? (
                        <div className="px-3.5 py-3 text-[11.5px] text-muted">
                          No models under this provider yet.
                        </div>
                      ) : (
                        <div className="divide-y divide-border">
                          {provider.models.map((entry) => {
                            const isDefault = entry.id === config.defaultModelId;
                            return (
                              <div
                                key={entry.id}
                                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-[12px] font-medium text-foreground">
                                      {entry.name}
                                    </span>
                                    {isDefault ? (
                                      <Badge variant="default" className="font-mono text-[10px]">
                                        Default
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <p className="truncate font-mono text-[10.5px] text-muted">
                                    {entry.model}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {!isDefault ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      disabled={busy}
                                      onClick={() => void setDefaultModel(entry)}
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
                                    onClick={() => void testModel(provider, entry)}
                                  >
                                    {testingId === entry.id ? (
                                      <Loader2 data-icon="inline-start" className="animate-spin" />
                                    ) : null}
                                    {testingId === entry.id ? "Testing" : "Test"}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    disabled={busy}
                                    onClick={() => {
                                      setFeedback(null);
                                      setProviderDraft(null);
                                      setModelDraft({
                                        providerId: provider.id,
                                        id: entry.id,
                                        name: entry.name,
                                        model: entry.model,
                                        setAsDefault: isDefault,
                                        isNew: false,
                                      });
                                    }}
                                  >
                                    Edit
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    disabled={busy}
                                    aria-label={`Remove model ${entry.name}`}
                                    className="text-muted hover:text-destructive"
                                    onClick={() => void removeModel(provider, entry)}
                                  >
                                    <Trash2 />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {modelDraft && modelDraft.providerId === provider.id ? (
                        <ModelDraftForm
                          draft={modelDraft}
                          providerName={provider.name}
                          busy={busy}
                          onChange={setModelDraft}
                          onCancel={() => setModelDraft(null)}
                          onSubmit={(e) => void saveModelDraft(e)}
                        />
                      ) : null}
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          )}

          {providerDraft ? (
            <ProviderDraftForm
              draft={providerDraft}
              busy={busy}
              onChange={setProviderDraft}
              onClearKey={() => void clearProviderDraftKey()}
              onCancel={() => setProviderDraft(null)}
              onSubmit={(e) => void saveProviderDraft(e)}
            />
          ) : null}

          {feedback ? <FeedbackBanner feedback={feedback} /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Assistant Persona &amp; Style</CardTitle>
          <CardDescription>
            Define how the assistant should structure replies (such as asking for concise SQL,
            comparison tables, or step-by-step coaching hints). Workbench tools, active SQL
            dialect rules, and read-only safety constraints apply automatically.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <Field>
            <FieldLabel htmlFor="ai-system-prompt">Persona &amp; output instructions</FieldLabel>
            <Textarea
              id="ai-system-prompt"
              rows={9}
              value={promptText}
              placeholder={DEFAULT_SYSTEM_PROMPT}
              onChange={(event) => setPromptDraft(event.target.value)}
              className="min-h-44 bg-surface font-mono text-[11.5px] leading-relaxed"
            />
            <p className="mt-1 text-[11px] text-muted-dim">
              Example prompts you can type in chat matching these rules: &ldquo;just SQL&rdquo;,
              &ldquo;compare INNER vs LEFT JOIN in a table&rdquo;, or &ldquo;give me a hint first&rdquo;.
            </p>
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void saveSystemPrompt(DEFAULT_SYSTEM_PROMPT, true)}
            >
              <RotateCcw data-icon="inline-start" />
              Reset to default
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || !loaded || !promptDirty}
              onClick={() => void saveSystemPrompt(promptText)}
            >
              {busy ? (
                <Loader2 data-icon="inline-start" className="animate-spin" />
              ) : (
                <Check data-icon="inline-start" />
              )}
              Save prompt
            </Button>
          </div>

          {promptFeedback ? <FeedbackBanner feedback={promptFeedback} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
