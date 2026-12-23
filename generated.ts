// The static per-model data of Ollama Cloud, from the pi-ollama-cloud extension's generated tables
// (models.dev's ollama-cloud provider, generated 2026-10-20): which models think with which levels, what they
// cost per million tokens, and their probed output limits. A model with no entry keeps the callers' fallbacks
// (zero cost, 32768 tokens), so an unknown model id stays conservative.

/** What a model costs per million tokens, and its cached tokens' rates. */
export interface ModelPrice {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

/** The per-model prices, per million tokens (equivalent pay-as-you-go rates; Ollama Cloud is billed by subscription). */
export const MODEL_PRICING: Record<string, ModelPrice> = {
	beam: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	"clef:27b": { input: 0.24, output: 0, cacheRead: 0.24, cacheWrite: 0 },
	"deepseek-v4-pro:0813": { input: 1.32, output: 3.96, cacheRead: 0.044, cacheWrite: 0 },
	"deepseek-v4.1-flash": { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 },
	"deepseek-v4.1-flash:1017": { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 },
	"gemma4:31b": { input: 0.14, output: 0.4, cacheRead: 0.05, cacheWrite: 0 },
	"glm-5.2": { input: 1.4, output: 4.4, cacheRead: 0.26, cacheWrite: 0 },
	"glm-5.3": { input: 1.4, output: 4.4, cacheRead: 0.26, cacheWrite: 0 },
	"glm-5.3-flash": { input: 0.15, output: 0.5, cacheRead: 0.03, cacheWrite: 0 },
	"gpt-oss:120b": { input: 0.15, output: 0.6, cacheRead: 0.014, cacheWrite: 0 },
	"gpt-oss:20b": { input: 0.07, output: 0.3, cacheRead: 0.035, cacheWrite: 0 },
	"kimi-k2.6": { input: 0.95, output: 4, cacheRead: 0.16, cacheWrite: 0 },
	"kimi-k2.7-code": { input: 0.95, output: 4, cacheRead: 0.19, cacheWrite: 0 },
	"kimi-k3": { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 0 },
	"minimax-m2.7": { input: 0.3, output: 1.2, cacheRead: 0.06, cacheWrite: 0 },
	"minimax-m3": { input: 0.6, output: 2.4, cacheRead: 0.12, cacheWrite: 0 },
	"minimax-m3.1-flash": { input: 0.15, output: 0.6, cacheRead: 0.015, cacheWrite: 0 },
	"mistral-large-3:675b": { input: 0.5, output: 1.5, cacheRead: 0.5, cacheWrite: 0 },
	"mistral-large-4": { input: 0.68, output: 2.09, cacheRead: 0.07, cacheWrite: 0 },
	"muse-spark-open": { input: 1.25, output: 4.25, cacheRead: 0.15, cacheWrite: 0 },
	"nemotron-3-nano:30b": { input: 0.06, output: 0.24, cacheRead: 0.06, cacheWrite: 0 },
	"nemotron-3-super": { input: 0.015, output: 0.6, cacheRead: 0.015, cacheWrite: 0 },
	"nemotron-3-ultra": { input: 0.1, output: 3, cacheRead: 0.1, cacheWrite: 0 },
};

/** The probed max output tokens per model. */
export const MODEL_MAX_OUTPUT_TOKENS: Record<string, number> = {
	beam: 131072,
	"deepseek-v4-pro:0813": 65536,
	"deepseek-v4.1-flash": 393216,
	"deepseek-v4.1-flash:1017": 393216,
	"gemma4:31b": 262144,
	"glm-5.2": 131072,
	"glm-5.3": 524288,
	"glm-5.3-flash": 524288,
	"gpt-oss:120b": 131072,
	"gpt-oss:20b": 131072,
	"kimi-k2.6": 262144,
	"kimi-k2.7-code": 262144,
	"kimi-k3": 524288,
	"minimax-m2.7": 131072,
	"minimax-m3": 131072,
	"minimax-m3.1-flash": 524288,
	"mistral-large-3:675b": 262144,
	"mistral-large-4": 262144,
	"muse-spark-open": 524288,
	"nemotron-3-nano:30b": 131072,
	"nemotron-3-super": 65536,
	"nemotron-3-ultra": 65536,
};

/** Which models think, and by which levels models.dev says: the reasoning options the API takes. */
export type ModelsDevReasoningOption =
	| { type: "toggle" }
	| {
			type: "effort";
			values: Array<"none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "default" | null>;
	  };

export const MODEL_REASONING_OPTIONS: Record<string, ModelsDevReasoningOption[]> = {
	beam: [{ type: "effort", values: ["low", "medium", "high", "xhigh", "max"] }],
	"deepseek-v4-flash": [{ type: "toggle" }, { type: "effort", values: ["high", "max"] }],
	"deepseek-v4-flash:0731": [{ type: "toggle" }, { type: "effort", values: ["high", "max"] }],
	"deepseek-v4-pro": [{ type: "toggle" }, { type: "effort", values: ["high", "max"] }],
	"deepseek-v4-pro:0813": [{ type: "toggle" }, { type: "effort", values: ["high", "max"] }],
	"deepseek-v4.1-flash": [{ type: "toggle" }, { type: "effort", values: ["low", "high", "max"] }],
	"deepseek-v4.1-flash:1017": [{ type: "toggle" }, { type: "effort", values: ["low", "high", "max"] }],
	"gemma4:31b": [{ type: "toggle" }],
	"glm-5.1": [{ type: "toggle" }],
	"glm-5.2": [{ type: "effort", values: ["high", "max"] }],
	"glm-5.3": [{ type: "effort", values: ["low", "high", "max"] }],
	"glm-5.3-flash": [{ type: "effort", values: ["low", "high", "max"] }],
	"gpt-oss:120b": [{ type: "effort", values: ["low", "medium", "high"] }],
	"gpt-oss:20b": [{ type: "effort", values: ["low", "medium", "high"] }],
	"kimi-k2.5": [{ type: "toggle" }],
	"kimi-k2.6": [{ type: "toggle" }],
	"kimi-k2.7-code": [{ type: "toggle" }],
	"kimi-k3": [{ type: "toggle" }, { type: "effort", values: ["low", "high", "max"] }],
	"minimax-m2.5": [],
	"minimax-m2.7": [{ type: "toggle" }],
	"minimax-m3": [{ type: "toggle" }, { type: "effort", values: ["low", "medium", "high", "max"] }],
	"minimax-m3.1-flash": [{ type: "effort", values: ["low", "medium", "high", "xhigh", "max"] }],
	"mistral-large-4": [{ type: "effort", values: ["none", "high"] }],
	"muse-spark-open": [{ type: "effort", values: ["low", "medium", "high", "xhigh"] }],
	"nemotron-3-nano:30b": [{ type: "toggle" }],
	"nemotron-3-super": [{ type: "toggle" }],
	"nemotron-3-ultra": [{ type: "toggle" }],
	"qwen3.5:397b": [{ type: "toggle" }],
};

/** `table`'s entry for `id`, exact first, then its `:tag` family (a variant inherits its family's metadata). */
function entryFor<T>(id: string, table: Readonly<Record<string, T>>): T | undefined {
	if (Object.hasOwn(table, id)) return table[id];
	const colon = id.lastIndexOf(":");
	if (colon <= 0) return undefined;
	const family = id.slice(0, colon);
	return Object.hasOwn(table, family) ? table[family] : undefined;
}

/** The price for model `id`, its family's for a variant; zero for an unmapped model. */
export function resolvePrice(id: string): ModelPrice {
	return entryFor(id, MODEL_PRICING) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
}

/** The probed max output tokens for model `id`, its family's for a variant; 32768 for an unmapped model. */
export function resolveMaxTokens(id: string): number {
	return entryFor(id, MODEL_MAX_OUTPUT_TOKENS) ?? 32768;
}
