// The catalog from ollama.com's sources, assembled from a stubbed fetch: the ids read, the detail probes' answers
// turned into pi-ai models, the tools capability the chat filter is, and the words a failure keeps (never a body).

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCompat, fetchCatalog, fetchModelIds, isChatModel } from "../catalog-fetch.ts";

const LIST_URL = "https://ollama.com/v1/models";
/** `fetch` stubbed to one `LIST_URL` answer and per-model `SHOW_URL` answers keyed by the model asked. */
function stubFetch(models: readonly string[], show: ReadonlyMap<string, unknown>, status = 200): void {
	const global = globalThis as { fetch: typeof fetch };
	let asked = "";
	global.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		asked = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
		if (asked === LIST_URL) {
			return new Response(JSON.stringify({ data: models.map((id) => ({ id, name: id })) }), { status });
		}
		const body = JSON.parse((init?.body as string) ?? "{}") as { model?: string };
		const model = body.model ?? "";
		const answer = show.get(model);
		return new Response(answer === undefined ? "{}" : JSON.stringify(answer), { status: 200 });
	}) as typeof fetch;
}

test("/v1/models is read as its data's ids", async () => {
	stubFetch(["llama4:latest", "glm-5.3-flash"], new Map());
	const ids = await fetchModelIds(undefined, 10_000, undefined);
	assert.deepEqual(ids, ["llama4:latest", "glm-5.3-flash"]);
});

test("a malformed id in the list is refused, a body never sent on", async () => {
	stubFetch(["fine", 3 as unknown as string], new Map());
	await assert.rejects(() => fetchModelIds(undefined, 10_000, undefined), /no model id at data\[1\]/);
});

test("only the tools-capable models are listed, thinking and vision laid on", async () => {
	stubFetch(
		["glm-5.3-flash", "llama4:latest", "gemma4:31b"],
		new Map<string, unknown>([
			[
				"glm-5.3-flash",
				{
					capabilities: ["tools", "thinking"],
					model_info: { "glm.context_length": 524288 },
				},
			],
			["llama4:latest", { capabilities: ["tools", "vision"], model_info: null }],
			["gemma4:31b", { capabilities: [] }],
		]),
	);
	const { models, failed } = await fetchCatalog(
		["glm-5.3-flash", "llama4:latest", "gemma4:31b"],
		undefined,
		10_000,
		undefined,
	);
	assert.equal(failed, 0);
	assert.deepEqual(
		models.map((model) => model.id),
		["glm-5.3-flash", "llama4:latest"],
	);
	const glm = models[0]!;
	assert.equal(glm.reasoning, true);
	assert.equal(glm.contextWindow, 524288);
	assert.equal(glm.maxTokens, 524288);
	assert.deepEqual(glm.cost, { input: 0.15, output: 0.5, cacheRead: 0.03, cacheWrite: 0 });
	assert.deepEqual(glm.input, ["text"]);
	const llama = models[1]!;
	assert.deepEqual(llama.input, ["text", "image"]);
	assert.equal(llama.reasoning, false);
	assert.equal(llama.contextWindow, 32768);
});

test("the request fields name the compatible surface at ollama.com", async () => {
	stubFetch(["glm-5.3-flash"], new Map([["glm-5.3-flash", { capabilities: ["tools"] }]]));
	const { models } = await fetchCatalog(["glm-5.3-flash"], "sk-key", 10_000, undefined);
	const model = models[0]!;
	assert.equal(model.type, "chat");
	assert.equal(model.api, "openai-completions");
	assert.equal(model.provider, "ollama-cloud");
	assert.equal(model.baseUrl, "https://ollama.com/v1");
	assert.deepEqual(model.compat, buildCompat());
});

test("a model whose detail probe failed is dropped and counted", async () => {
	stubFetch(
		["glm-5.3-flash", "llama4:latest"],
		new Map<string, unknown>([["glm-5.3-flash", { capabilities: ["tools"] }]]),
	);
	const { models, failed } = await fetchCatalog(["glm-5.3-flash", "llama4:latest"], undefined, 10_000, undefined);
	assert.deepEqual(
		models.map((model) => model.id),
		["glm-5.3-flash"],
	);
	assert.equal(failed, 1);
});

test("the clef families are never chat models here even when they carry tools", () => {
	assert.equal(isChatModel("clef:27b"), false);
	assert.equal(isChatModel("clef-flash:latest"), false);
	assert.equal(isChatModel("glm-5.3-flash"), true);
});
