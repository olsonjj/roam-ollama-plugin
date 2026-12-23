// The kind's sign-in flow (`modelsFlow`): one method, a typed key, adopted by its make or a sign-in again. No pi-ai
// provider takes part: the key is used as it is, as Bearer over the compatible surface at ollama.com.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import type { CredentialFlow } from "@earendil-works/pi-roam/v1/server/auth";
import { ModelsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The kind's one method: an API key. */
const API_KEY = "api_key";

/** The kind's flow (named as the kind): the key the person types, as pi-ai's API key credential. */
export function modelsFlow(): CredentialFlow {
	return {
		flow: flowOf(ModelsKind),
		methods: [{ method: API_KEY, label: messages.message("keyLabel") }],
		// Its one failure is the person's own cancel: nothing of a provider's to keep out.
		failures: "own",
		run: async (interaction) => {
			const key = await interaction.prompt({ type: "secret", message: "ollama.com API key" });
			// pi-ai's API key credential, JSON.
			const credential: JsonValue = { type: "api_key", key };
			return credential;
		},
	};
}
