// The one live catalog a Pi's Ollama Cloud providers share: the model list and every model's details, fetched with
// whichever provider's key asks first and kept for the freshness window, so a Pi with several provider things makes
// one set of requests, not one per thing. A successful fetch goes to every provider's saved copy; a failed one
// leaves the last good one in place. The key is never kept here: it is only passed to the fetch that needs it.

import { FETCH_TIMEOUT_MS, fetchCatalog, fetchModelIds } from "./catalog-fetch.ts";
import type { SavedCatalog } from "./store.ts";

/** How long a fetched catalog serves every provider before a check fetches again. */
export const CATALOG_FRESH_MS = 4 * 60 * 60 * 1000;

/** How long one shared fetch runs, whoever asked for it: the callers' own signals only end their waiting. */
const FETCH_BUDGET_MS = 30_000;

/** The reason `signal` ended (`AbortSignal.reason`, or a plain error where a platform gives none). */
function abortReason(signal: AbortSignal): unknown {
	return signal.reason ?? new Error("The request was aborted.");
}

/**
 * `promise`, settled for a caller whose `signal` ends first: the shared fetch keeps running for the other callers.
 * The caller's own wait ends; the work does not.
 */
function waitFor<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === undefined) return promise;
	if (signal.aborted) return Promise.reject(abortReason(signal));
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => {
			signal.removeEventListener("abort", onAbort);
			reject(abortReason(signal));
		};
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener("abort", onAbort);
				reject(error);
			},
		);
	});
}

/** The catalog as fetched from ollama.com with one key. */
export type CatalogFetch = (key: string, signal: AbortSignal | undefined) => Promise<SavedCatalog>;

/** A Pi's shared catalog (see `SharedCatalogCache`). */
export interface SharedCatalog {
	/** The last catalog fetched or restored here (`null`: none yet). */
	readonly current: SavedCatalog | null;
	/** The shared catalog, fetched with `key` when stale (or whenever `force` is set); one fetch at a time. */
	fetch(key: string, signal: AbortSignal | undefined, force?: boolean): Promise<SavedCatalog>;
	/** A catalog a provider restored from its own store, offered to the other providers when it is newer. */
	adopt(snapshot: SavedCatalog): void;
	/** Follows the shared catalog's changes until the returned function is called. */
	subscribe(listener: (snapshot: SavedCatalog) => void): () => void;
}

/** Fetches the list and the details, and refuses a partial list (a lost detail hides a model). */
async function fetchLive(key: string, signal: AbortSignal | undefined): Promise<SavedCatalog> {
	const ids = await fetchModelIds(key, FETCH_TIMEOUT_MS, signal);
	const { models, failed } = await fetchCatalog(ids, key, FETCH_TIMEOUT_MS, signal);
	if (failed > 0) {
		// A partial list is not the catalog: keeping it would hide the models whose details were lost for four hours.
		throw new Error(`${failed} of Ollama Cloud's models could not be read; keeping the last good list instead.`);
	}
	if (models.length === 0) {
		throw new Error("The models listed at ollama.com here include no model Pi can use.");
	}
	return { models: [...models], checkedAt: Date.now() };
}

/**
 * The shared catalog of one server (one Pi): one fetch at a time, fresh for `CATALOG_FRESH_MS`, every provider told
 * of a new one. Made once per server by `serveOllamaModels`, so a test's server has its own.
 */
export class SharedCatalogCache implements SharedCatalog {
	#current: SavedCatalog | null = null;
	#inflight: Promise<SavedCatalog> | null = null;
	readonly #listeners = new Set<(snapshot: SavedCatalog) => void>();
	readonly #fetch: CatalogFetch;

	constructor(fetch: CatalogFetch = (key, signal) => fetchLive(key, signal)) {
		this.#fetch = fetch;
	}

	get current(): SavedCatalog | null {
		return this.#current;
	}

	/** The shared catalog, fetched with `key` when stale (or whenever `force` is set); one fetch at a time. */
	async fetch(key: string, signal: AbortSignal | undefined, force = false): Promise<SavedCatalog> {
		if (signal?.aborted === true) throw abortReason(signal);
		if (!force && this.#current !== null && Date.now() - this.#current.checkedAt < CATALOG_FRESH_MS) {
			return this.#current;
		}
		// The request has its own lifetime: a caller's abort ends its wait, not the other providers' refresh.
		const run = this.#inflight ?? this.#start(key);
		return waitFor(run, signal);
	}

	/** Starts the one shared fetch with a lifetime of its own. */
	#start(key: string): Promise<SavedCatalog> {
		const run = this.#fetch(key, AbortSignal.timeout(FETCH_BUDGET_MS))
			.then((snapshot) => {
				// Two fetches in one millisecond are still two catalogs: keep their times in order.
				const at = Math.max(snapshot.checkedAt, (this.#current?.checkedAt ?? -1) + 1);
				const next = at === snapshot.checkedAt ? snapshot : { ...snapshot, checkedAt: at };
				this.#current = next;
				this.#tell();
				return next;
			})
			.finally(() => {
				this.#inflight = null;
			});
		this.#inflight = run;
		return run;
	}

	/** A catalog a provider restored from its own store, offered to the other providers when it is newer. */
	adopt(snapshot: SavedCatalog): void {
		if (this.#current !== null && snapshot.checkedAt <= this.#current.checkedAt) return;
		this.#current = snapshot;
		this.#tell();
	}

	/** Follows the shared catalog's changes until the returned function is called. */
	subscribe(listener: (snapshot: SavedCatalog) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Tells every provider of a new shared catalog. */
	#tell(): void {
		if (this.#current === null) return;
		for (const listener of [...this.#listeners]) listener(this.#current);
	}
}
