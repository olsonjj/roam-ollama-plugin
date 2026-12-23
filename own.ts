// What the plugin's own facets share, not its public contract: the provider id, its name and the addresses its
// requests and catalog fetches use. Other plugins need the kind (`contract.ts`), never these.

import type { ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";

/** The pi-ai provider id the models' definitions and requests carry (`provider` field). */
export const PROVIDER_TYPE = "ollama-cloud" as ProviderTypeId;

/** The provider's name as people know it. */
export const PROVIDER_NAME = "Ollama Cloud";

/** The address the catalog is served at (its REST base). */
export const OLLAMA_BASE = "https://ollama.com";

/** The address the OpenAI-compatible requests go to, with the stored key as Bearer. */
export const OLLAMA_V1 = `${OLLAMA_BASE}/v1`;
