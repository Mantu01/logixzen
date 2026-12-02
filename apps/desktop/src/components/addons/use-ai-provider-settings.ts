"use client";

import { useState, type FormEvent } from "react";
import { ASSISTANT_ADDON_ID } from "@/shared/addons";
import {
  activateAssistantAddon,
  useInstalledAddons,
} from "@/lib/addons/use-addon-slot";
import {
  DEFAULT_SYSTEM_PROMPT,
  clearProviderApiKey,
  createAiId,
  getProviderApiKey,
  inferProviderName,
  setProviderApiKey,
  syncDesktopAiToAddon,
  useDesktopAiModels,
  writeDesktopAiConfig,
  type DesktopAiModel,
  type DesktopAiProvider,
  type DesktopAiProviderView,
} from "@/lib/addons/ai-models";
import { errorMessage } from "@logixzen/ui/lib/utils";

export interface ProviderDraft {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  isNew: boolean;
  hasExistingKey: boolean;
  models: DesktopAiModel[];
}

export interface ModelDraft {
  providerId: string;
  id: string;
  name: string;
  model: string;
  setAsDefault: boolean;
  isNew: boolean;
}

export type AiFeedback = { ok: boolean; text: string };

export const createProviderDraft = (): ProviderDraft => ({
  id: createAiId("provider"),
  name: "",
  baseUrl: "",
  apiKey: "",
  isNew: true,
  hasExistingKey: false,
  models: [{ id: createAiId("model"), name: "", model: "" }],
});

export const editProviderDraft = (provider: DesktopAiProviderView): ProviderDraft => ({
  id: provider.id,
  name: provider.name,
  baseUrl: provider.baseUrl,
  apiKey: "",
  isNew: false,
  hasExistingKey: provider.hasKey,
  models: [],
});

export function useAiProviderSettings() {
  const addons = useInstalledAddons();
  const assistantAddon = addons.find((item) => item.id === ASSISTANT_ADDON_ID);
  const addonReady = Boolean(
    assistantAddon && assistantAddon.enabled && assistantAddon.state === "active",
  );

  const { config, providers, loaded, reload } = useDesktopAiModels();
  const [providerDraft, setProviderDraft] = useState<ProviderDraft | null>(null);
  const [modelDraft, setModelDraft] = useState<ModelDraft | null>(null);
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [promptFeedback, setPromptFeedback] = useState<AiFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AiFeedback | null>(null);

  const runBusy = async (
    task: () => Promise<string | null>,
    onFeedback: (next: AiFeedback | null) => void = setFeedback,
  ): Promise<void> => {
    setBusy(true);
    onFeedback(null);
    try {
      const text = await task();
      await reload();
      if (text) onFeedback({ ok: true, text });
    } catch (caught) {
      onFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  const resolveDefaultAfter = (
    nextProviders: DesktopAiProvider[],
    preferred?: string,
  ): string => {
    const allIds = nextProviders.flatMap((p) => p.models.map((m) => m.id));
    if (preferred && allIds.includes(preferred)) return preferred;
    if (allIds.includes(config.defaultModelId)) return config.defaultModelId;
    return allIds[0] ?? "";
  };

  const installOrEnable = async (): Promise<void> => {
    setInstalling(true);
    setFeedback(null);
    try {
      if (!(await activateAssistantAddon(assistantAddon))) return;
      const freshConfig = await reload();
      await syncDesktopAiToAddon(freshConfig, true);
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setInstalling(false);
    }
  };

  const saveProviderDraft = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!providerDraft) return;
    const baseUrl = providerDraft.baseUrl.trim();
    if (!baseUrl) {
      setFeedback({ ok: false, text: "Enter a Base URL." });
      return;
    }
    const providerName = providerDraft.name.trim() || inferProviderName(baseUrl);
    let cleanedNewModels: DesktopAiModel[] = [];

    if (providerDraft.isNew) {
      cleanedNewModels = providerDraft.models
        .map((item) => ({
          id: item.id,
          model: item.model.trim(),
          name: item.name.trim() || item.model.trim(),
        }))
        .filter((item) => item.model.length > 0);
      if (cleanedNewModels.length === 0) {
        setFeedback({ ok: false, text: "Add at least one model ID for this provider." });
        return;
      }
      const seen = new Set<string>();
      for (const m of cleanedNewModels) {
        if (seen.has(m.model)) {
          setFeedback({ ok: false, text: `Duplicate model ID “${m.model}”.` });
          return;
        }
        seen.add(m.model);
      }
    }

    await runBusy(async () => {
      if (providerDraft.apiKey.trim().length > 0) {
        await setProviderApiKey(providerDraft.id, providerDraft.apiKey);
      }
      const nextProviders = providerDraft.isNew
        ? [
            ...config.providers,
            { id: providerDraft.id, name: providerName, baseUrl, models: cleanedNewModels },
          ]
        : config.providers.map((item) =>
            item.id === providerDraft.id ? { ...item, name: providerName, baseUrl } : item,
          );
      await writeDesktopAiConfig({
        ...config,
        providers: nextProviders,
        defaultModelId: resolveDefaultAfter(
          nextProviders,
          providerDraft.isNew && !config.defaultModelId ? cleanedNewModels[0]?.id : undefined,
        ),
      });
      setProviderDraft(null);
      return providerDraft.isNew
        ? `Added provider “${providerName}”.`
        : `Saved provider “${providerName}”.`;
    });
  };

  const removeProvider = (provider: DesktopAiProviderView): Promise<void> =>
    runBusy(async () => {
      await clearProviderApiKey(
        provider.id,
        provider.models.map((item) => item.id),
      );
      const nextProviders = config.providers.filter((p) => p.id !== provider.id);
      await writeDesktopAiConfig({
        ...config,
        providers: nextProviders,
        defaultModelId: resolveDefaultAfter(nextProviders),
      });
      if (providerDraft?.id === provider.id) setProviderDraft(null);
      if (modelDraft?.providerId === provider.id) setModelDraft(null);
      return `Removed provider “${provider.name}”.`;
    });

  const clearProviderDraftKey = async (): Promise<void> => {
    if (!providerDraft) return;
    await runBusy(async () => {
      const existing = config.providers.find((p) => p.id === providerDraft.id);
      await clearProviderApiKey(
        providerDraft.id,
        existing?.models.map((m) => m.id) ?? [],
      );
      setProviderDraft({ ...providerDraft, apiKey: "", hasExistingKey: false });
      return "Cleared stored API key.";
    });
  };

  const saveModelDraft = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!modelDraft) return;
    const model = modelDraft.model.trim();
    const displayName = modelDraft.name.trim() || model;
    if (!model) {
      setFeedback({ ok: false, text: "Enter a Model ID." });
      return;
    }
    const targetProvider = config.providers.find((p) => p.id === modelDraft.providerId);
    if (!targetProvider) return;
    if (targetProvider.models.some((m) => m.id !== modelDraft.id && m.model === model)) {
      setFeedback({
        ok: false,
        text: `Model ID “${model}” already exists under “${targetProvider.name}”.`,
      });
      return;
    }

    await runBusy(async () => {
      const nextEntry: DesktopAiModel = { id: modelDraft.id, name: displayName, model };
      const nextProviders = config.providers.map((p) =>
        p.id === targetProvider.id
          ? {
              ...p,
              models: modelDraft.isNew
                ? [...p.models, nextEntry]
                : p.models.map((m) => (m.id === nextEntry.id ? nextEntry : m)),
            }
          : p,
      );
      await writeDesktopAiConfig({
        ...config,
        providers: nextProviders,
        defaultModelId: resolveDefaultAfter(
          nextProviders,
          modelDraft.setAsDefault ? nextEntry.id : undefined,
        ),
      });
      setModelDraft(null);
      return modelDraft.isNew ? `Added model “${displayName}”.` : `Saved model “${displayName}”.`;
    });
  };

  const setDefaultModel = (model: DesktopAiModel): Promise<void> =>
    runBusy(async () => {
      await writeDesktopAiConfig({ ...config, defaultModelId: model.id });
      return `“${model.name}” is now the default model.`;
    });

  const removeModel = (provider: DesktopAiProviderView, model: DesktopAiModel): Promise<void> =>
    runBusy(async () => {
      const nextProviders = config.providers.map((p) =>
        p.id === provider.id
          ? { ...p, models: p.models.filter((m) => m.id !== model.id) }
          : p,
      );
      await writeDesktopAiConfig({
        ...config,
        providers: nextProviders,
        defaultModelId: resolveDefaultAfter(nextProviders),
      });
      if (modelDraft?.id === model.id) setModelDraft(null);
      return `Removed model “${model.name}”.`;
    });

  const testModel = async (
    provider: DesktopAiProviderView,
    model: DesktopAiModel,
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
    setTestingId(model.id);
    setFeedback(null);
    try {
      const apiKey =
        (await getProviderApiKey(
          provider.id,
          provider.models.map((item) => item.id),
        )) || undefined;
      const result = (await api.invoke(ASSISTANT_ADDON_ID, "connection.test", {
        config: {
          id: model.id,
          name: model.name,
          model: model.model,
          baseUrl: provider.baseUrl,
          providerId: provider.id,
          providerName: provider.name,
        },
        apiKey,
      })) as { ok: boolean; error?: string };
      setFeedback({
        ok: result.ok,
        text: result.ok
          ? `“${provider.name} · ${model.name}” connected.`
          : `“${provider.name} · ${model.name}”: ${result.error ?? "Connection failed."}`,
      });
    } catch (caught) {
      setFeedback({ ok: false, text: errorMessage(caught) });
    } finally {
      setTestingId(null);
    }
  };

  const saveSystemPrompt = (nextPrompt: string, reset = false): Promise<void> =>
    runBusy(async () => {
      await writeDesktopAiConfig({
        ...config,
        systemPrompt: nextPrompt.trim() || DEFAULT_SYSTEM_PROMPT,
      });
      setPromptDraft(null);
      return reset ? "Reset system prompt to default." : "System prompt saved.";
    }, setPromptFeedback);

  const savedPrompt = config.systemPrompt || DEFAULT_SYSTEM_PROMPT;
  const promptText = promptDraft ?? savedPrompt;
  const promptDirty = promptText.trim() !== savedPrompt.trim();

  return {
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
  };
}
