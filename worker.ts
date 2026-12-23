// The plugin's models on a session's worker: the request code the sessions' held providers use, pi-ai's
// openai-completions code (`/v1/worker`), with the request fields the definitions carry (`baseUrl`, the Ollama compat).
// It lists no models and resolves no auth of its own: the held provider gives both.

import type { Provider } from "@earendil-works/pi-roam/v1";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi, type ProviderStreams } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { ModelsKind } from "./contract.ts";
import { PROVIDER_NAME, PROVIDER_TYPE } from "./own.ts";

/** The kind's request code, made at its first use and kept by its owner. */
let code: Provider | undefined;

/** The kind's request code: each request through pi-ai's openai-completions code. */
function make(): Provider {
	const streams: ProviderStreams = openAICompletionsApi();
	return {
		id: PROVIDER_TYPE,
		name: PROVIDER_NAME,
		auth: { apiKey: { name: "API key", resolve: async () => undefined } },
		chatApis: ["openai-completions"],
		getModels: () => [],
		stream: (model, context, options) => streams.stream(model, context, options),
		streamSimple: (model, context, options) => streams.streamSimple(model, context, options),
	};
}

export default defineFacet((_host, self) => {
	thingHarness(self, ModelsKind);
	// The code made at its first load, kept by its owner.
	self.contribute(ModelProviderCode, [
		{
			kind: ModelsKind.name,
			load: async () => {
				if (code === undefined) code = make();
				return code;
			},
		},
	]);
});
