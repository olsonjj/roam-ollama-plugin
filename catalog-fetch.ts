// The live catalog, served at ollama.com: the model ids (`/v1/models`), each model's capabilities and context
// length (`/api/show`), and their assembly into pi-ai's chat models. The static tables (`generated.ts`,
// `thinking-levels.ts`) fill in what the API doesn't expose; a model with no entry keeps the fallbacks.
// The key never appears in an error: the fetches are plain, and the messages carry statuses, never bodies.

import type { Api, Model } from "@earendil-works/pi-roam/v1";
import { resolveMaxTokens, resolvePrice } from "./generated.ts";
import { OLLAMA_BASE, OLLAMA_V1, PROVIDER_TYPE } from "./own.ts";
import { type LiveThinking, resolve as resolveThinkingLevelMap } from "./thinking-levels.ts";

/** How long one fetch may take. */
export const FETCH_TIMEOUT_MS = 10_000;

/** How many models' details are fetched at once. */
const CONCURRENCY = 8;

/** The context window a model with none reported keeps (conservative). */
const DEFAULT_CONTEXT_LENGTH = 32768;

/** What POST /api/show answers for one model (what of it is read). */
export interface OllamaShowResponse {
	model_info?: Record<string, unknown> | null;
	capabilities: string[];
	thinking?: LiveThinking | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The `thinking` part of an answer (see `LiveThinking`): absent, null, or a values list with its default. */
function isOllamaThinking(value: unknown): value is LiveThinking {
	if (!isRecord(value) || !Array.isArray(value.values)) return false;
	if (!value.values.every((level) => typeof level === "boolean" || typeof level === "string")) return false;
	return value.default === undefined || typeof value.default === "boolean" || typeof value.default === "string";
}

function isOllamaShowResponse(value: unknown): value is OllamaShowResponse {
	return (
		isRecord(value) &&
		(value.model_info === undefined || value.model_info === null || isRecord(value.model_info)) &&
		Array.isArray(value.capabilities) &&
		value.capabilities.every((capability) => typeof capability === "string") &&
		(value.thinking === undefined || value.thinking === null || isOllamaThinking(value.thinking))
	);
}

/**
 * The model families never offered as chat models even when /api/show advertises tools (`clef`, served through
 * another API). The family is an id's part before its `:`.
 */
const EXCLUDED_CHAT_MODEL_FAMILIES = new Set(["clef", "clef-flash"]);

/** Whether an Ollama Cloud model id is offered as a chat model. */
export function isChatModel(id: string): boolean {
	const family = id.split(":", 1)[0]!;
	return !EXCLUDED_CHAT_MODEL_FAMILIES.has(family);
}

/** The context length a model's `model_info` reports (`.context_length` of any key), 32768 with none. */
function contextLength(modelInfo: Record<string, unknown>): number {
	for (const key of Object.keys(modelInfo)) {
		if (!key.endsWith(".context_length")) continue;
		const value = modelInfo[key];
		if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
	}
	return DEFAULT_CONTEXT_LENGTH;
}

/**
 * The explicit compat of an Ollama Cloud model's `openai-completions` requests (pi-ai's
 * `OpenAICompletionsCompat`), every flag set: Ollama takes the OpenAI-compatibility surface of
 * docs.ollama.com/api/openai-compatibility (system role, `reasoning_effort`, `max_tokens`, native thinking,
 * usage in streams; no `store`, strict mode, developer role or long cache retention).
 */
export function buildCompat(): Model<Api>["compat"] {
	return {
		supportsDeveloperRole: false,
		supportsReasoningEffort: true,
		supportsStore: false,
		maxTokensField: "max_tokens",
		supportsUsageInStreaming: true,
		requiresToolResultName: false,
		requiresAssistantAfterToolResult: false,
		requiresThinkingAsText: false,
		requiresReasoningContentOnAssistantMessages: false,
		thinkingFormat: "openai",
		supportsStrictMode: false,
		sendSessionAffinityHeaders: false,
		supportsLongCacheRetention: false,
		zaiToolStream: false,
	};
}

/** One pi-ai chat model, assembled. */
export type Assembled = Pick<
	Model<Api>,
	| "id"
	| "name"
	| "type"
	| "api"
	| "provider"
	| "baseUrl"
	| "reasoning"
	| "thinkingLevelMap"
	| "input"
	| "cost"
	| "contextWindow"
	| "maxTokens"
	| "compat"
>;

/**
 * One model as its details make it: the id's static data merged over its capabilities (thinking levels, input
 * modalities, context window) and the request fields (`api`, `provider`, `baseUrl`) laid on.
 */
export function assembleModel(id: string, data: OllamaShowResponse): Assembled {
	const price = resolvePrice(id);
	return {
		id,
		name: id,
		type: "chat",
		api: "openai-completions",
		provider: PROVIDER_TYPE,
		baseUrl: OLLAMA_V1,
		reasoning: data.capabilities.includes("thinking"),
		thinkingLevelMap: resolveThinkingLevelMap(id, data.capabilities, data.thinking),
		input: data.capabilities.includes("vision") ? (["text", "image"] as const) : (["text"] as const),
		cost: { input: price.input, output: price.output, cacheRead: price.cacheRead, cacheWrite: price.cacheWrite },
		contextWindow: contextLength(data.model_info ?? {}),
		maxTokens: resolveMaxTokens(id),
		compat: buildCompat(),
	};
}

/** What a fetch of the catalog's sources takes: the JSON body's fields, and the key for its Bearer. */
export interface CatalogFetchInit {
	method?: string;
	headers?: Record<string, string>;
	body?: string;
	/** The key, sent as Bearer (never in a query, never logged). */
	secret?: string | undefined;
}

/** `fetch` of `url` with `init`, answered as JSON, at most `timeoutMs` (and `signal`'s end) long. */
async function fetchJsonWithTimeout(
	url: string,
	init: CatalogFetchInit,
	timeoutMs: number,
	signal: AbortSignal | undefined,
): Promise<unknown> {
	const { secret, headers, ...rest } = init;
	// The key is a Bearer: laid here, never in a query, never logged.
	const laid: Record<string, string> =
		secret === undefined ? (headers ?? {}) : { ...(headers ?? {}), Authorization: `Bearer ${secret}` };
	const response = await fetch(url, {
		...rest,
		headers: laid,
		signal:
			signal === undefined
				? AbortSignal.timeout(timeoutMs)
				: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
	});
	if (response.status === 429) throw new Error("Ollama Cloud rate limited this request; try again shortly.");
	if (!response.ok) {
		// Only the status: a body may echo a header.
		throw new Error(`Ollama Cloud answered ${response.status} ${response.statusText} for ${url}`);
	}
	try {
		return await response.json();
	} catch {
		// A JSON parse error quotes a snippet of the body, which may echo a header or a key: fixed words only.
		throw new Error(`Ollama Cloud answered a body that is not JSON for ${url}`);
	}
}

/**
 * Ollama Cloud's listed model ids (`/v1/models`, public; sent with `key` as Bearer when one is resolved), each
 * a trimmed, non-empty string.
 */
export async function fetchModelIds(
	key: string | undefined,
	timeoutMs: number,
	signal: AbortSignal | undefined,
): Promise<string[]> {
	const data = await fetchJsonWithTimeout(`${OLLAMA_BASE}/v1/models`, { secret: key }, timeoutMs, signal);
	if (!isRecord(data) || !Array.isArray(data.data)) {
		throw new Error("Ollama Cloud's model list came in an unexpected shape.");
	}
	const ids: string[] = [];
	for (const [index, model] of data.data.entries()) {
		if (!isRecord(model) || typeof model.id !== "string" || model.id.trim() !== model.id || model.id === "") {
			throw new Error(`Ollama Cloud's model list holds no model id at data[${index}].`);
		}
		ids.push(model.id);
	}
	return ids;
}

/** `fn` over `items`, `concurrency` at a time, each answered and settled (never rejecting). */
async function concurrentMap<T, R>(
	items: readonly T[],
	concurrency: number,
	fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
	const answers: PromiseSettledResult<R>[] = new Array(items.length);
	let at = 0;
	const worker = async (): Promise<void> => {
		while (at < items.length) {
			const index = at++;
			try {
				answers[index] = { status: "fulfilled", value: await fn(items[index]!) };
			} catch (error: unknown) {
				answers[index] = { status: "rejected", reason: error };
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
	return answers;
}

/**
 * The capabilities of the chat models among `ids`, fetched 8 at a time (`/api/show`, keyless-public, sent with
 * the key as Bearer when one is resolved). The count of the details lost is in the answer: a caller treats a
 * partial list as a failed refresh, since a lost detail hides a model. Throws when the list fetch fails or
 * every detail fetch fails.
 */
export async function fetchCatalog(
	ids: readonly string[],
	key: string | undefined,
	timeoutMs: number,
	signal: AbortSignal | undefined,
): Promise<{ readonly models: readonly Assembled[]; readonly failed: number }> {
	const chatIds = ids.filter(isChatModel);
	if (chatIds.length === 0) throw new Error("Ollama Cloud's model list offers no chat model here.");
	const settled = await concurrentMap(chatIds, CONCURRENCY, async (id) => {
		const data = await fetchJsonWithTimeout(
			`${OLLAMA_BASE}/api/show`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ model: id }),
				secret: key,
			},
			timeoutMs,
			signal,
		);
		if (!isOllamaShowResponse(data)) {
			throw new Error(`Ollama Cloud answered an unexpected shape for model ${id}.`);
		}
		return [id, data] as const;
	});
	const models: Assembled[] = [];
	let failed = 0;
	for (const result of settled) {
		if (result.status === "fulfilled") {
			const [id, data] = result.value;
			// A model without the tools capability can't carry a conversation: not offered.
			if (isChatModel(id) && data.capabilities.includes("tools")) models.push(assembleModel(id, data));
		} else {
			failed++;
		}
	}
	return { models, failed };
}
