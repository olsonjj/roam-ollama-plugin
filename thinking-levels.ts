// Thinking-level mapping for Ollama Cloud models. The live source is /api/show's `thinking` object: its
// `values` (booleans, and effort names where the model takes them) and `default`. The models.dev table baked
// into `generated.ts` is an override where it has verified per-model options, from the pi-ollama-cloud
// extension's probing, and the probe results that a model can't turn thinking off (`hidesOff`) are applied on
// top of both. A model with neither a live `thinking` field nor a table entry keeps `DEFAULT`, conservative.
// A `null` level is hidden in pickers; a level's value is the `reasoning_effort` sent. Ollama's
// OpenAI-compatible API maps "none" to a boolean model's `false` and its compatibility efforts to `true`
// (docs.ollama.com/api/openai-compatibility), so a toggle's one level sends "medium", and off sends "none".

import { MODEL_REASONING_OPTIONS, type ModelsDevReasoningOption } from "./generated.ts";

/** Which `reasoning_effort` each pi level sends, or `null` when hidden. */
export type ThinkingLevelMap = {
	off: string | null;
	minimal: string | null;
	low: string | null;
	medium: string | null;
	high: string | null;
	xhigh: string | null;
};

/** `/api/show`'s `thinking` (what of it is read): its accepted levels and its default. */
export type LiveThinking = {
	values: readonly (boolean | string)[];
	default?: boolean | string;
};

/** Default, for a model whose `/api/show` has no `thinking` field and no table entry: off/low/medium/high/xhigh. */
export const DEFAULT: ThinkingLevelMap = {
	off: "none",
	minimal: null,
	low: "low",
	medium: "medium",
	high: "high",
	xhigh: "max",
};

/**
 * Models where a live probe of `reasoning_effort:"none"` still produced reasoning (thinking cannot be
 * disabled), so `off` is hidden. Exact ids hide only the named variant; family prefixes cover future revisions
 * of the same family. gpt-oss is family-wide (both probed variants leaked, and it is documented for the
 * family); minimax is not: minimax-m3 honors `none`, so only the verified-leaking minimax-m2.7 is pinned by id.
 */
const OFF_NULL_EXACT = new Set(["minimax-m2.7"]);
const OFF_NULL_FAMILIES = ["gpt-oss"];

function hidesOff(id: string): boolean {
	return OFF_NULL_EXACT.has(id) || OFF_NULL_FAMILIES.some((prefix) => id.startsWith(prefix));
}

function applyOffRestriction(id: string, map: ThinkingLevelMap): ThinkingLevelMap {
	return hidesOff(id) ? { ...map, off: null } : map;
}

/**
 * An effort value onto the pi level key and the `reasoning_effort` to send. Ollama's top effort
 * value is "max"; pi exposes it via the xhigh level, so "max" (and "xhigh"/"ultra") map to the xhigh key.
 */
const EFFORT_TO_LEVEL: Record<string, { key: "minimal" | "low" | "medium" | "high" | "xhigh"; value: string }> = {
	minimal: { key: "minimal", value: "minimal" },
	low: { key: "low", value: "low" },
	medium: { key: "medium", value: "medium" },
	high: { key: "high", value: "high" },
	xhigh: { key: "xhigh", value: "xhigh" },
	max: { key: "xhigh", value: "max" },
	ultra: { key: "xhigh", value: "ultra" },
};

/** A map from models.dev `reasoning_options` (see the file's head): the table's override for a known model. */
function buildMap(options: readonly ModelsDevReasoningOption[], id: string): ThinkingLevelMap {
	const map: ThinkingLevelMap = {
		off: hidesOff(id) ? null : "none",
		minimal: null,
		low: null,
		medium: null,
		high: null,
		xhigh: null,
	};
	// A toggle-only model is binary (on/off): a single level, no graded effort.
	if (options.length > 0 && options.every((option) => option.type === "toggle")) {
		return { ...map, medium: "medium" };
	}
	const efforts = options.flatMap((option) => (option.type === "effort" ? (option.values ?? []) : []));
	for (const effort of efforts) {
		const target = effort !== null && effort !== "default" ? EFFORT_TO_LEVEL[effort] : undefined;
		if (target !== undefined) map[target.key] = target.value;
	}
	return map;
}

/**
 * A map from `/api/show`'s `thinking.values` (see `LiveThinking`). `false` is off; `true` is the one level of
 * a boolean-only model (sent as `"medium"`, which Ollama maps to true); an effort name is its level. A value
 * the map doesn't know is left out.
 */
function buildLiveMap(thinking: LiveThinking, id: string): ThinkingLevelMap {
	const map: ThinkingLevelMap = {
		off: null,
		minimal: null,
		low: null,
		medium: null,
		high: null,
		xhigh: null,
	};
	let toggled = false;
	for (const value of thinking.values) {
		if (value === false || value === "false") {
			map.off = "none";
		} else if (value === true || value === "true") {
			toggled = true;
		} else if (value === "none") {
			map.off = "none";
		} else if (typeof value === "string") {
			const target = EFFORT_TO_LEVEL[value];
			if (target !== undefined) map[target.key] = target.value;
		}
	}
	if (toggled) map.medium = "medium";
	return applyOffRestriction(id, map);
}

/** `MODEL_REASONING_OPTIONS[id]` with own properties only (an inherited "constructor" would crash `buildMap`). */
function ownOptions(id: string): readonly ModelsDevReasoningOption[] | undefined {
	return Object.hasOwn(MODEL_REASONING_OPTIONS, id) ? MODEL_REASONING_OPTIONS[id] : undefined;
}

/** The table's options for `id`, exact first, then its `:tag` family; an empty entry is no override. */
function tableOptions(id: string): readonly ModelsDevReasoningOption[] | undefined {
	const exact = ownOptions(id);
	if (exact !== undefined && exact.length > 0) return exact;
	const colon = id.lastIndexOf(":");
	if (colon <= 0) return undefined;
	const family = ownOptions(id.slice(0, colon));
	return family !== undefined && family.length > 0 ? family : undefined;
}

/**
 * The thinking level map for model `id` with `capabilities` and its `/api/show` `thinking` (`undefined` for a
 * model that doesn't think). The table's verified options win where they exist; else the live `thinking.values`
 * make the map; else (no table entry, no live field) `DEFAULT`.
 */
export function resolve(
	id: string,
	capabilities: readonly string[],
	thinking?: LiveThinking | null,
): ThinkingLevelMap | undefined {
	if (!capabilities.includes("thinking")) return undefined;
	const options = tableOptions(id);
	if (options !== undefined) return buildMap(options, id);
	if (thinking !== undefined && thinking !== null) return buildLiveMap(thinking, id);
	return applyOffRestriction(id, DEFAULT);
}
