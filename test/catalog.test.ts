// The catalog from ollama.com's sources, assembled from a stubbed fetch: the ids read, the detail probes' answers
// turned into pi-ai models, the tools capability the chat filter is, and the words a failure keeps (never a body).

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Context, Writable } from "@earendil-works/pi-roam/v1";
import { assembleModel, buildCompat, fetchCatalog, fetchModelIds, isChatModel } from "../catalog-fetch.ts";
import { type CatalogOps, OllamaCloudModels, type Shown } from "../models.ts";
import { SharedCatalogCache } from "../shared-catalog.ts";
import type { CatalogRow, SavedCatalog } from "../store.ts";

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

/** A shown-list cell with the writable's surface (`self.writable` in the server). */
function shownCell(): Writable<Shown> {
	const cell = {
		value: { kind: "none" } as Shown,
		set(value: Shown) {
			cell.value = value;
		},
	};
	return cell as unknown as Writable<Shown>;
}

/** A check's ops with the saved catalog `stored` (none), a key, and the saves recorded. */
function checkOps(
	saved: Parameters<CatalogOps["saveCatalog"]>[1][],
	stored: CatalogRow | null = null,
	shared: SharedCatalogCache = new SharedCatalogCache(),
): CatalogOps {
	return {
		catalogNow: async () => stored,
		keyOf: async () => "sk-test",
		saveCatalog: async (_token, catalog) => {
			saved.push(catalog);
		},
		shared,
	};
}

/** A saved catalog of two models, checked at `checkedAt`. */
function storedCatalog(checkedAt: number): CatalogRow {
	return {
		provider: "provider" as CatalogRow["provider"],
		token: "token",
		catalog: {
			models: [
				assembleModel("glm-5.3-flash", { capabilities: ["tools"] }),
				assembleModel("llama4:latest", { capabilities: ["tools"] }),
			],
			checkedAt,
		},
	};
}

test("a check whose detail probes all answer saves the whole catalog", async () => {
	stubFetch(
		["glm-5.3-flash", "llama4:latest"],
		new Map<string, unknown>([
			["glm-5.3-flash", { capabilities: ["tools"] }],
			["llama4:latest", { capabilities: ["tools"] }],
		]),
	);
	const saved: Parameters<CatalogOps["saveCatalog"]>[1][] = [];
	const models = new OllamaCloudModels(checkOps(saved), shownCell());
	await models.follow("token", {} as Context);
	const outcome = await models.check({} as Context);
	assert.equal(outcome.kind, "done");
	assert.equal(saved.length, 1);
	assert.deepEqual(
		saved[0]!.models.map((model) => (model as { id: string }).id),
		["glm-5.3-flash", "llama4:latest"],
	);
	const now = models.shownNow();
	assert.equal(now.kind, "listed");
	assert.deepEqual(now.kind === "listed" ? now.infos.map((info) => info.model) : [], [
		"glm-5.3-flash",
		"llama4:latest",
	]);
});

test("a check with a lost detail is failed, not saved as a complete catalog", async () => {
	stubFetch(
		["glm-5.3-flash", "llama4:latest"],
		new Map<string, unknown>([["glm-5.3-flash", { capabilities: ["tools"] }]]),
	);
	const saved: Parameters<CatalogOps["saveCatalog"]>[1][] = [];
	const models = new OllamaCloudModels(checkOps(saved), shownCell());
	await models.follow("token", {} as Context);
	const outcome = await models.check({} as Context);
	assert.equal(outcome.kind, "failed");
	assert.equal(saved.length, 0, "the surviving models are not saved over the last good list");
	assert.match(outcome.kind === "failed" ? outcome.reason : "", /1 of Ollama Cloud's models/);
	assert.equal(models.shownNow().kind, "failed");
});

test("a partial check keeps the last good list shown, with its refresh time", async () => {
	const stored = storedCatalog(1_700_000_000_000);
	stubFetch(
		["glm-5.3-flash", "llama4:latest"],
		new Map<string, unknown>([["glm-5.3-flash", { capabilities: ["tools"] }]]),
	);
	const saved: Parameters<CatalogOps["saveCatalog"]>[1][] = [];
	const models = new OllamaCloudModels(checkOps(saved, stored), shownCell());
	await models.follow("token", {} as Context);
	const before = models.shownNow();
	assert.equal(before.kind, "listed");
	const outcome = await models.check({} as Context);
	assert.equal(outcome.kind, "failed");
	assert.equal(saved.length, 0, "the lost detail does not replace the good saved catalog");
	const after = models.shownNow();
	assert.equal(after.kind, "listed");
	if (after.kind === "listed") {
		assert.deepEqual(
			after.infos.map((info) => info.model),
			["glm-5.3-flash", "llama4:latest"],
		);
		assert.deepEqual(after.refreshedAt, before.kind === "listed" ? before.refreshedAt : undefined);
		assert.equal(after.failure?.kind, "failed");
	}
});

test("the clef families are never chat models here even when they carry tools", () => {
	assert.equal(isChatModel("clef:27b"), false);
	assert.equal(isChatModel("clef-flash:latest"), false);
	assert.equal(isChatModel("glm-5.3-flash"), true);
});
test("a body that is not JSON is never quoted in the failure", async () => {
	const global = globalThis as { fetch: typeof fetch };
	global.fetch = (async () =>
		new Response("<html>Authorization: Bearer sk-secret-123</html>", { status: 200 })) as typeof fetch;
	await assert.rejects(fetchModelIds("sk-secret-123", 10_000, undefined), (error: unknown) => {
		const message = error instanceof Error ? error.message : String(error);
		assert.match(message, /not JSON/);
		assert.equal(message.includes("sk-secret-123"), false);
		assert.equal(message.includes("<html>"), false);
		return true;
	});
});
test("providers share one catalog fetch, and a refresh updates them all", async () => {
	let ids = ["glm-5.3-flash", "llama4:latest"];
	let show = new Map<string, unknown>([
		["glm-5.3-flash", { capabilities: ["tools"] }],
		["llama4:latest", { capabilities: ["tools"] }],
	]);
	const calls = { list: 0, show: 0 };
	const global = globalThis as { fetch: typeof fetch };
	global.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
		if (url === LIST_URL) {
			calls.list++;
			return new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), { status: 200 });
		}
		calls.show++;
		const body = JSON.parse((init?.body as string) ?? "{}") as { model?: string };
		return new Response(JSON.stringify(show.get(body.model ?? "") ?? {}), { status: 200 });
	}) as typeof fetch;

	const shared = new SharedCatalogCache();
	const savedA: Parameters<CatalogOps["saveCatalog"]>[1][] = [];
	const savedB: Parameters<CatalogOps["saveCatalog"]>[1][] = [];
	const a = new OllamaCloudModels({ ...checkOps(savedA, null, shared), keyOf: async () => "sk-a" }, shownCell());
	const b = new OllamaCloudModels({ ...checkOps(savedB, null, shared), keyOf: async () => "sk-b" }, shownCell());
	try {
		await a.follow("token-a", {} as Context);
		await b.follow("token-b", {} as Context);
		const [first, second] = await Promise.all([a.check({} as Context), b.check({} as Context)]);
		assert.equal(first.kind, "done");
		assert.equal(second.kind, "done");
		// One list and one detail probe per model for both providers, though each has its own key.
		assert.deepEqual(calls, { list: 1, show: 2 });
		assert.equal(savedA.length, 1);
		assert.equal(savedB.length, 1);
		for (const shown of [a.shownNow(), b.shownNow()]) {
			assert.equal(shown.kind, "listed");
			assert.deepEqual(shown.kind === "listed" ? shown.infos.map((info) => info.model) : [], [
				"glm-5.3-flash",
				"llama4:latest",
			]);
		}

		// A Refresh on one reaches the other through the shared catalog (forced past the fresh window).
		ids = ["glm-5.3-flash", "llama4:latest", "hy4"];
		show = new Map<string, unknown>([
			["glm-5.3-flash", { capabilities: ["tools"] }],
			["llama4:latest", { capabilities: ["tools"] }],
			["hy4", { capabilities: ["tools"] }],
		]);
		await a.refresh();
		assert.equal(calls.list, 2);
		assert.equal(calls.show, 5);
		assert.equal(savedB.length, 2, "the other provider saved the refreshed list too");
		const other = b.shownNow();
		assert.equal(other.kind, "listed");
		const offered = other.kind === "listed" ? other.infos.map((info) => info.model) : [];
		assert.deepEqual(offered.toSorted(), ["glm-5.3-flash", "hy4", "llama4:latest"]);
	} finally {
		a.close();
		b.close();
	}
});
test("a refresh waits for its save, and a failed save is retried", async () => {
	let releaseSave: (() => void) | undefined;
	const gate = new Promise<void>((resolve) => {
		releaseSave = resolve;
	});
	let saves = 0;
	const shared = new SharedCatalogCache(async () => ({
		models: [assembleModel("glm-5.3-flash", { capabilities: ["tools"] })],
		checkedAt: 1,
	}));
	const ops: CatalogOps = {
		catalogNow: async () => null,
		keyOf: async () => "sk-test",
		saveCatalog: async () => {
			saves++;
			if (saves === 1) {
				await gate;
				throw new Error("the disk was full");
			}
		},
		shared,
	};
	const models = new OllamaCloudModels(ops, shownCell());
	try {
		await models.follow("token", {} as Context);
		let settled = false;
		const checking = models.check({} as Context).then(() => {
			settled = true;
		});
		await new Promise((resolve) => setTimeout(resolve, 10));
		assert.equal(settled, false, "the check waits for its save");
		releaseSave?.();
		await checking;
		assert.equal(saves, 1);
		// The same snapshot is still the shared one: the failed save is retried, not skipped.
		const again = await models.check({} as Context);
		assert.equal(again.kind, "done");
		assert.equal(saves, 2);
	} finally {
		models.close();
	}
});

test("one provider stopping its wait does not cancel the shared fetch", async () => {
	let resolveFetch: ((snapshot: SavedCatalog) => void) | undefined;
	let seenSignal: AbortSignal | undefined;
	const shared = new SharedCatalogCache((_key, signal) => {
		seenSignal = signal;
		return new Promise<SavedCatalog>((resolve) => {
			resolveFetch = resolve;
		});
	});
	const first = new AbortController();
	const waiting = shared.fetch("sk-a", first.signal);
	const healthy = shared.fetch("sk-b", undefined);
	first.abort();
	await assert.rejects(waiting);
	assert.equal(seenSignal?.aborted, false, "the shared request keeps its own lifetime");
	const snapshot: SavedCatalog = { models: [], checkedAt: 1 };
	resolveFetch?.(snapshot);
	assert.deepEqual(await healthy, snapshot);
});
test("a sign-in again while a save is running still shows and saves the shared list", async () => {
	let releaseSave: (() => void) | undefined;
	const saved: { token: string; snapshot: SavedCatalog }[] = [];
	const shared = new SharedCatalogCache(async () => ({
		models: [assembleModel("glm-5.3-flash", { capabilities: ["tools"] })],
		checkedAt: 1,
	}));
	const ops: CatalogOps = {
		catalogNow: async () => null,
		keyOf: async () => "sk-test",
		saveCatalog: async (token, snapshot) => {
			saved.push({ token, snapshot });
			if (saved.length === 1) {
				await new Promise<void>((resolve) => {
					releaseSave = resolve;
				});
			}
		},
		shared,
	};
	const models = new OllamaCloudModels(ops, shownCell());
	try {
		await models.follow("token-a", {} as Context);
		const checking = models.check({} as Context);
		await new Promise((resolve) => setTimeout(resolve, 10));
		// The key changes while the first save is held open.
		const following = models.follow("token-b", {} as Context);
		releaseSave?.();
		await Promise.all([checking, following]);
		const shown = models.shownNow();
		assert.equal(shown.kind, "listed");
		assert.deepEqual(shown.kind === "listed" ? shown.infos.map((info) => info.model) : [], ["glm-5.3-flash"]);
		assert.deepEqual(
			saved.map((entry) => entry.token),
			["token-a", "token-b"],
		);
	} finally {
		models.close();
	}
});
