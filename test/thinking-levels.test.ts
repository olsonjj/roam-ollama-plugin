// The thinking levels a model's id, capabilities and `/api/show` thinking make: the live values, the table's
// exact and family overrides, the defaults, the hidden levels, and nothing for a model that doesn't think.

import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveMaxTokens, resolvePrice } from "../generated.ts";
import { DEFAULT, resolve, type ThinkingLevelMap } from "../thinking-levels.ts";

test("a model that doesn't think has no map", () => {
	assert.equal(resolve("llama4:latest", ["tools"]), undefined);
});

test("a thinking model with no table entry keeps the defaults", () => {
	assert.deepEqual(resolve("some-family:7b", ["thinking", "tools"]), DEFAULT);
});

test("a family's entry covers its `:tag` ids", () => {
	const map = resolve("beam:large", ["thinking", "tools"]);
	assert.ok(map, "the table has the beam family");
	assert.equal(map.low, "low");
	assert.equal(map.medium, "medium");
	assert.equal(map.high, "high");
	assert.equal(map.xhigh, "max");
	assert.equal(map.minimal, null);
});

test("an effort model sends the efforts the table says, and no more", () => {
	const map = resolve("glm-5.3-flash", ["thinking", "tools"]);
	assert.ok(map);
	assert.deepEqual(map, {
		off: "none",
		minimal: null,
		low: "low",
		medium: null,
		high: "high",
		xhigh: "max",
	});
});

test("a toggle-only model has one level, medium", () => {
	const map = resolve("gemma4:31b", ["thinking", "tools"]);
	assert.ok(map);
	assert.deepEqual(map, {
		off: "none",
		minimal: null,
		low: null,
		medium: "medium",
		high: null,
		xhigh: null,
	});
});

test("a graded model's xhigh is null where the table has no such effort", () => {
	const map = resolve("gpt-oss:20b", ["thinking", "tools"]);
	assert.ok(map);
	assert.equal(map.xhigh, null);
	assert.equal(map.medium, "medium");
});

test("gpt-oss hides off (a live probe leaked reasoning at none), family-wide", () => {
	const map = resolve("gpt-oss:120b", ["thinking", "tools"]);
	assert.ok(map);
	assert.equal(map.off, null);
	assert.ok(map.medium !== null);
});

test("minimax-m2.7 hides off by its id, while minimax-m3 keeps it", () => {
	const m2 = resolve("minimax-m2.7", ["thinking", "tools"]);
	assert.ok(m2);
	assert.equal(m2.off, null);
	const m3 = resolve("minimax-m3", ["thinking", "tools"]);
	assert.ok(m3);
	assert.equal(m3.off, "none");
	assert.equal(m3.xhigh, "max");
});

test("an effort of none is no level (the map keeps its own off)", () => {
	const map = resolve("mistral-large-4", ["thinking", "tools"]);
	assert.ok(map);
	assert.equal(map.off, "none");
	assert.equal(map.high, "high");
	assert.equal(map.medium, null);
});

const shown = (map: ThinkingLevelMap): readonly string[] =>
	(["off", "minimal", "low", "medium", "high", "xhigh"] as const).filter((key) => map[key] !== null);

test("only levels the map shows reach a picker", () => {
	assert.deepEqual(shown(resolve("gemma4:31b", ["thinking", "tools"])!), ["off", "medium"]);
	assert.deepEqual(shown(resolve("glm-5.3-flash", ["thinking", "tools"])!), ["off", "low", "high", "xhigh"]);
	assert.deepEqual(shown(resolve("gpt-oss:20b", ["thinking", "tools"])!), ["low", "medium", "high"]);
});
test("live boolean values make a toggle: off and one level", () => {
	const map = resolve("hy4", ["thinking", "tools"], { values: [false, true], default: true });
	assert.deepEqual(map, {
		off: "none",
		minimal: null,
		low: null,
		medium: "medium",
		high: null,
		xhigh: null,
	});
});

test("live boolean and effort values (nemotron-3.5-super's shape) make off and medium", () => {
	const map = resolve("nemotron-3.5-super", ["thinking", "tools"], {
		values: [false, true, "medium"],
		default: true,
	});
	assert.deepEqual(map, {
		off: "none",
		minimal: null,
		low: null,
		medium: "medium",
		high: null,
		xhigh: null,
	});
});

test("live effort values make their levels and hide the rest (glm-5.4's shape)", () => {
	const map = resolve("glm-5.4", ["thinking", "tools"], {
		values: [false, "low", "high", "max"],
		default: "max",
	});
	assert.deepEqual(map, {
		off: "none",
		minimal: null,
		low: "low",
		medium: null,
		high: "high",
		xhigh: "max",
	});
});

test("a live model with no false value has no off level", () => {
	const map = resolve("future-model", ["thinking", "tools"], { values: ["low", "high"] });
	assert.deepEqual(map, {
		off: null,
		minimal: null,
		low: "low",
		medium: null,
		high: "high",
		xhigh: null,
	});
});

test("live values take precedence over the table where both exist", () => {
	const map = resolve("kimi-k3", ["thinking", "tools"], {
		values: [false, "low", "medium", "high", "max"],
		default: "max",
	});
	assert.ok(map);
	assert.deepEqual(
		["off", "minimal", "low", "medium", "high", "xhigh"].map((key) => map[key as keyof ThinkingLevelMap]),
		["none", null, "low", "medium", "high", "max"],
	);
});

test("the live field restores a level the table hid (deepseek-v4-pro:0813's shape)", () => {
	const map = resolve("deepseek-v4-pro:0813", ["thinking", "tools"], {
		values: [false, "low", "high", "max"],
		default: "low",
	});
	assert.ok(map);
	assert.equal(map.low, "low");
	assert.equal(map.medium, null);
	assert.equal(map.high, "high");
	assert.equal(map.xhigh, "max");
});

test("the can't-turn-off probe overrides a live false for minimax-m2.7", () => {
	const map = resolve("minimax-m2.7", ["thinking", "tools"], { values: [false, true], default: true });
	assert.ok(map);
	assert.equal(map.off, null);
	assert.equal(map.medium, "medium");
});

test("the can't-turn-off probe overrides a live false for a new gpt-oss variant", () => {
	const map = resolve("gpt-oss:999b", ["thinking", "tools"], {
		values: [false, "low", "medium", "high"],
		default: "medium",
	});
	assert.ok(map);
	assert.equal(map.off, null);
	assert.equal(map.medium, "medium");
});

test("string boolean values are read as the booleans they stand for", () => {
	const map = resolve("some-new-model", ["thinking", "tools"], { values: ["false", "true"] });
	assert.deepEqual(map, {
		off: "none",
		minimal: null,
		low: null,
		medium: "medium",
		high: null,
		xhigh: null,
	});
});
test("a variant inherits its family's price and max output tokens", () => {
	assert.deepEqual(resolvePrice("deepseek-v4.1-flash:1214"), resolvePrice("deepseek-v4.1-flash"));
	assert.notDeepEqual(resolvePrice("deepseek-v4.1-flash:1214"), {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
	});
	assert.equal(resolveMaxTokens("deepseek-v4.1-flash:1214"), 393216);
});
