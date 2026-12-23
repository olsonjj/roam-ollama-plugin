// The thinking levels a model's id and capabilities make: the table's exact and family entries, the defaults, the
// hidden levels, and nothing for a model that doesn't think.

import assert from "node:assert/strict";
import { test } from "node:test";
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
