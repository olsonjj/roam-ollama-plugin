// The plugin's contract (its kind, data only; every facet imports it): the Ollama Cloud model provider kind under
// `pi.providers.model-provider`, and the constants the facets share. A finished sign-in's credential stays on the
// server; only its attempt id reaches a make.

import { editor, obj, opt, type Static } from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { ollamacloudPlugin } from "./plugin.ts";

/** The pi-ai provider id the models' definitions and requests carry (`provider` field). */
export const PROVIDER_TYPE = "ollama-cloud" as ProviderTypeId;

/** The provider's name as people know it. */
export const PROVIDER_NAME = "Ollama Cloud";

/** The address the catalog is served at (its REST base). */
export const OLLAMA_BASE = "https://ollama.com";

/** The address the OpenAI-compatible requests go to, with the stored key as Bearer. */
export const OLLAMA_V1 = `${OLLAMA_BASE}/v1`;

/** What a make of the kind carries: the finished sign-in (its flow) to adopt. */
export const ModelsInput = obj({ attempt: opt(AttemptId) });

/** What a make of the kind carries (see `ModelsInput`). */
export type ModelsInput = Static<typeof ModelsInput>;

/**
 * An Ollama Cloud model provider (`john.ollamacloud.models`), under `pi.providers.model-provider`: made by a person
 * with their ollama.com API key (the kind's flow, a typed key), its models the account's live catalog kept on the
 * server. A person signs in; an agent asks.
 */
export const ModelsKind = ollamacloudPlugin.thing("models", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: ModelsInput,
});
