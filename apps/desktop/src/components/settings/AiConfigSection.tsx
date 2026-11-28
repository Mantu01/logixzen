"use client";

import { AiConfigCard } from "@logixzen/ui/components/ai-config-card";
import { useAiStore } from "@/stores/useAiStore";

export function AiConfigSection(): React.ReactElement {
  const {
    provider,
    model,
    apiKey,
    baseUrl,
    privacySettings,
    setProvider,
    setModel,
    setApiKey,
    setBaseUrl,
    setPrivacySettings,
    testConnection,
    clearApiKey,
  } = useAiStore();

  return (
    <AiConfigCard
      provider={provider}
      model={model}
      apiKey={apiKey}
      baseUrl={baseUrl}
      privacySettings={privacySettings}
      storageNotice="Key configured — stored securely on this machine."
      onProviderChange={setProvider}
      onModelChange={setModel}
      onApiKeySave={setApiKey}
      onBaseUrlChange={setBaseUrl}
      onPrivacyChange={setPrivacySettings}
      onTestConnection={testConnection}
      onClearApiKey={clearApiKey}
    />
  );
}
