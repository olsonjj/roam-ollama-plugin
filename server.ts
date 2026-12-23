// The plugin on the server: the kind's flow (a typed key), its store, the fetching of its models, and the kind's
// object (its members and hooks). The key never leaves this facet's server: its bytes go from the sign-in attempt to
// Secrets under the thing, and out at the one use of each request or fetch (models.ts).

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	defineFacet,
	invalid,
	type MessageData,
	type PersonId,
	type PiRoamPrincipal,
	PluginError,
	type Problem,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { type AttemptId, type FlowName, flowOf } from "@earendil-works/pi-roam/v1/auth";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelProviderInfo,
	PromptCache,
	type ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { ModelDefinitions, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { ModelsKind } from "./contract.ts";
import { modelsFlow } from "./flow.ts";
import { messages } from "./messages.ts";
import { keyOf, OLLAMA_MODEL_DEFINITIONS, OllamaOffered, serveOllamaModels } from "./models.ts";
import { PROVIDER_NAME, PROVIDER_TYPE } from "./own.ts";
import { ollamacloudPlugin } from "./plugin.ts";
import { OllamaStore, serveOllamaStore } from "./store.ts";

/** The provider's prompt cache settings: pi's defaults until its Manage changes them. */
const PromptCacheValue = ollamacloudPlugin.thingValue(ModelsKind, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

/** A thing-maker as its call says it (a structural view of a kind call's `by`). */
type By = { readonly kind: string; readonly person?: PersonId };

/** An error saying `message`, with `details` ("": none), as the kind's members refuse. */
function ollamacloudError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(
		ollamacloudPlugin.id("models"),
		details === "" ? `ollama cloud: ${message.key}` : `ollama cloud: ${message.key}: ${details}`,
		problem,
	);
}

/** Only a person supplies or replaces a model provider's credential; an agent asks. */
function personOf(by: By, flow: FlowName): PersonId {
	if (by.kind !== "person" || by.person === undefined) {
		throw invalid("args", `john.ollamacloud: a person signs in to ${flow}`, {
			message: messages.message("finishSignIn"),
		});
	}
	return by.person;
}

/** Saves the attempt's key under the provider thing (its Secrets), and commits the token with its store. */
async function adopt(
	provider: ProviderId,
	person: PersonId,
	attempt: AttemptId,
	flow: FlowName,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const { token } = await saveSignInCredential(
		{ person, attempt, flow, thing: provider, binding: "unbound" },
		// The key is pi-ai's API key credential, checked as far as it can be without a request.
		(credential) => {
			const at = credential as { readonly type?: unknown } | null;
			if (at === null || typeof at !== "object" || at.type !== "api_key") {
				throw invalid("args", `john.ollamacloud: the sign-in holds no key`, {
					message: messages.message("finishSignIn"),
				});
			}
			return { value: credential, metadata: null };
		},
		ctx,
	);
	await (await ctx.get(OllamaStore, {})).save({ provider, token }, ctx);
}

export default defineFacet((host, self) => {
	const flow = flowOf(ModelsKind);
	self.contribute(CredentialFlows, [modelsFlow()]);
	serveOllamaStore(host);
	serveOllamaModels(host);
	self.contribute(ModelDefinitions, [OLLAMA_MODEL_DEFINITIONS]);
	thingServer(host, ModelsKind, {
		// Device policy may restrict making the kind's model providers (`make`, by the kind's entry or the interface's).
		policy: { restrict: {} },
		values: [PromptCacheValue],
		implement: ({ thing: provider, caller, self }) => {
			const store = self.get(OllamaStore, {});
			const secrets = self.get(Secrets, {});
			const offered = self.get(OllamaOffered, { provider });
			// A request's key read also says what it found: a key gone since the last check flips the status at once.
			const key = keyOf(secrets, provider, (state, token) => {
				// Server-internal state: no caller's admission is needed to note it.
				void offered.noteKeyState({ token, state }, BACKGROUND_CONTEXT).catch(() => undefined);
			});
			const promptCache = PromptCacheValue.at(self, provider);
			const row = self.liveQuery(store.tokens.one, { provider }, { first: 1 });
			return {
				info: self.derive(
					[row, offered.catalog, offered.keyState],
					([{ rows }, catalog, keyState]): ModelProviderInfo => ({
						providerType: PROVIDER_TYPE,
						providerName: PROVIDER_NAME,
						method: "api_key",
						// No token, or the key is gone: a sign-in again. A vault failing now is not.
						status: rows[0] === undefined || keyState === "missing" ? "signInAgain" : "signedIn",
						catalog,
					}),
				),
				// Read whole: a model list shows every model of its provider.
				models: self.list("models", offered.rows).value,
				modelsRefreshedAt: offered.refreshedAt,
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
				authorize: async (_args, ctx) => {
					const token = row.value.rows[0]?.token;
					if (token === undefined) throw ollamacloudError(messages.message("notSignedIn"), "");
					return { auth: { apiKey: await key(token, ctx) } };
				},
				signInAgain: async ({ attempt }, ctx) => {
					await adopt(provider, personOf(caller, flow), attempt, flow, ctx);
					return null;
				},
				refreshModels: (_args, ctx) => offered.refresh({}, ctx),
			};
		},
		/** Saves its maker's key with the thing (its Secrets and store), before the make commits. */
		making: async ({ thing: provider, input, by, kept }, ctx) => {
			// The kind is made with a sign-in: no file keeps its key.
			if (kept !== null) {
				throw invalid("args", `john.ollamacloud: ${provider} is made with a sign-in, not from a file`, {
					message: messages.message("finishSignIn"),
				});
			}
			const person = personOf(by, flow);
			const { attempt } = input;
			if (attempt === undefined) {
				throw invalid("args", `john.ollamacloud: a person signs in to ${flow}`, {
					message: messages.message("finishSignIn"),
				});
			}
			await adopt(provider, person, attempt, flow, ctx);
		},
		/** Removes its row and saved catalog; the credential follows the Thing's lifecycle. */
		deleted: async (thing: ThingId, ctx) => {
			await (await ctx.get(OllamaStore, {})).drop({ provider: thing }, ctx);
		},
	});
});
