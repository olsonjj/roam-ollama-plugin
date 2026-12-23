// The models Ollama Cloud lists for a model provider thing, on the server (`OllamaOffered`): the saved list restored
// at once (a restart shows it before any request), checked again when older than four hours, one check at a time, and
// a check at once when the token changes to one the saved list wasn't fetched with. The key never enters this file
// beyond a local: it is decoded at the fetch under `withSecret` and gone at once; a check's failure is fixed words and
// the status line of the list itself, never a body.
//
// `OllamaOffered` goes live with its first list; a check cut at its save leaves the last list shown. A person's
// Refresh runs to its end whether or not its caller still waits.

import {
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	epochOf,
	type FacetHost,
	type Factory,
	isChordError,
	type JsonValue,
	type MessageData,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	PluginError,
	type Problem,
	type Reference,
	reportError,
	type Static,
	str,
	unknown,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import {
	ModelCatalog,
	ModelId,
	type ModelInfo,
	ModelsRefreshedAt,
	ProviderId,
	messages as providersMessages,
	TypedModelInfo,
} from "@earendil-works/pi-roam/v1/providers";
import { type AnyModel, isModelType } from "@earendil-works/pi-roam/v1/server";
import {
	CheckSchedule,
	type ModelDefinitionSource,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	typedModelInfo,
	usableModels,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { ModelsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { ollamacloudPlugin } from "./plugin.ts";
import { type SharedCatalog, SharedCatalogCache } from "./shared-catalog.ts";
import { type CatalogRow, OllamaStore, type SavedCatalog } from "./store.ts";

/** How long after a good check the next one is due. */
const REFRESH_MS = 4 * 60 * 60 * 1000;

/** How long after a failed check the next one is due. */
const RETRY_MS = 15 * 60 * 1000;

/** How long a check has from its key on, its saves included. */
const BUDGET_MS = 30_000;

/** What the kind knows of its key: not read yet, read, gone for good, or unreadable for now. */
export const KeyState = oneOf("unknown", "usable", "missing", "unavailable");

/** What the kind knows of its key (see `KeyState`). */
export type KeyState = Static<typeof KeyState>;

/** What the models are for a model provider thing now (`shown`). */
export type Shown =
	| { readonly kind: "none" }
	| {
			readonly kind: "listed";
			readonly infos: ModelInfo[];
			readonly typed: TypedModelInfo[];
			readonly definitions: ReadonlyMap<string, JsonValue>;
			readonly refreshedAt: ModelsRefreshedAt;
			/** The last check's failure while this good list stays shown (`null`: the last check was good). */
			readonly failure: ModelCatalog | null;
	  }
	| { readonly kind: "failed"; readonly catalog: ModelCatalog };

/** No models offered (no sign-in yet, or not restored yet). Never changed. */
const NO_SHOWN: Shown = { kind: "none" };

/** No models. Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** No image or classifier models. Never changed. */
const NO_TYPED: TypedModelInfo[] = [];

/** The models can be listed (the rows and the failures say whether any came). */
const LISTED: ModelCatalog = { kind: "listed" };

/** No sign-in: nothing refreshed, nothing to refresh. */
const NOT_REFRESHABLE: ModelsRefreshedAt = { kind: "none" };

/** Models, but no good fetch yet. */
const NOT_REFRESHED: ModelsRefreshedAt = { kind: "never" };

/** What a check came to: done, failed (its reason), superseded (the token changed, or the object ended), or nothing. */
type CheckOutcome =
	| { readonly kind: "done" }
	| { readonly kind: "failed"; readonly reason: string }
	| { readonly kind: "superseded" }
	| { readonly kind: "signedOut" };

/** A good check. */
const DONE: CheckOutcome = { kind: "done" };

/** A check cut by the token's change or the object's end. */
const SUPERSEDED: CheckOutcome = { kind: "superseded" };

/** Nothing to fetch with: the provider has no sign-in. */
const SIGNED_OUT: CheckOutcome = { kind: "signedOut" };

/** What the fetching of `provider`'s list needs of the served objects: its saved list, its key, the save. */
export type CatalogOps = {
	/** The saved catalog copy with the token it was fetched with (`null`: none saved). */
	readonly catalogNow: (context: Context) => Promise<CatalogRow | null>;
	/** The key of the credential at `token`, decoded (thrown on: the key is not to be had). */
	readonly keyOf: (token: string, context: Context) => Promise<string>;
	/** The saved catalog copy set, bound to the `token` the fetch used. */
	readonly saveCatalog: (token: string, catalog: SavedCatalog, context: Context) => Promise<void>;
	/** What a read of the key found (`unknown` while no token is followed). */
	readonly keyState?: (state: KeyState) => void;
	/** The Pi's shared live catalog (one network fetch per freshness window for every provider). */
	readonly shared: SharedCatalog;
};

/** An error saying `message`, with `details` ("": none), as the kind's members refuse. */
function ollamacloudError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(
		ollamacloudPlugin.id("models"),
		details === "" ? `ollama cloud: ${message.key}` : `ollama cloud: ${message.key}: ${details}`,
		problem,
	);
}

/** `error` as words for a status line's details. */
function wordsOf(error: unknown): string {
	return (error instanceof Error ? error.message : String(error)).trim();
}

/** A stored credential that is not one this plugin can use (its bytes never reach an error). */
class UnusableKey extends Error {}

/**
 * The stored credential as its plain key (pi-ai's API key credential). The vault's bytes are zeroed by `withSecret`;
 * the decoded string cannot be, so it lives only as long as its caller keeps it.
 */
function decodeKey(value: Uint8Array): string {
	let credential: unknown;
	try {
		credential = JSON.parse(new TextDecoder().decode(value));
	} catch {
		throw new UnusableKey();
	}
	if (typeof credential !== "object" || credential === null) throw new UnusableKey();
	const at = credential as { readonly type?: unknown; readonly key?: unknown };
	if (at.type !== "api_key" || typeof at.key !== "string" || at.key === "") throw new UnusableKey();
	return at.key;
}

/**
 * The kind's key read from Secrets: its credential's plain key, for the requests' Bearer (and never for a log, a page
 * or an error). Reports its state through `onState`: `usable`, `missing` (gone, damaged or not a key: a sign-in again)
 * or `unavailable` (the vault failed now: a retry).
 */
export function keyOf(
	secrets: Reference<typeof Secrets>,
	provider: ProviderId,
	onState?: (state: KeyState, token: string, context: Context) => void,
): (token: string, context: Context) => Promise<string> {
	return async (token: string, context: Context) => {
		try {
			const key = await withSecret(secrets, { thing: provider, token }, decodeKey, context);
			onState?.("usable", token, context);
			return key;
		} catch (error: unknown) {
			if (context.abortSignal?.aborted === true) throw error;
			if (error instanceof UnusableKey || valueUnavailable(error)) {
				onState?.("missing", token, context);
				throw ollamacloudError(messages.message("keyGone"), "");
			}
			onState?.("unavailable", token, context);
			throw ollamacloudError(messages.message("keyUnavailable"), "");
		}
	};
}

/** The models of every type `models` lists, with when the list was fetched. */
function listedOf(models: readonly AnyModel[], refreshedAt: ModelsRefreshedAt): Extract<Shown, { kind: "listed" }> {
	const infos: ModelInfo[] = [];
	const typed: TypedModelInfo[] = [];
	const definitions = new Map<string, JsonValue>();
	for (const model of models) {
		if (isModelType(model, "chat")) {
			infos.push(modelInfo(model));
			definitions.set(model.id, modelDefinition(model));
		} else if (isModelType(model, "image") || isModelType(model, "classifier")) {
			typed.push(typedModelInfo(model));
		}
	}
	return { kind: "listed", infos, typed, definitions, refreshedAt, failure: null };
}

/** The saved list of a model provider's Ollama Cloud models as shown (`null`: none). */
const listedShownOf = (shown: Shown): Extract<Shown, { kind: "listed" }> | null =>
	shown.kind === "listed" ? shown : null;

/** Runs the checks of one model provider thing one at a time, restoring and checking. */
export class OllamaCloudModels {
	readonly #catalog: CatalogOps;
	readonly #shown: Writable<Shown>;
	readonly #schedule = new CheckSchedule();
	readonly #line = new Queue();
	#followed: string | null = null;
	#runs = new AbortController();
	#ended: AbortSignal | undefined;
	/** The shared snapshot last shown and saved. */
	#applied: SavedCatalog | null = null;
	/** The snapshot last asked to show (a newer one supersedes an older save). */
	#requested: { readonly snapshot: SavedCatalog; readonly token: string } | null = null;
	/** The save of the snapshot being applied, so a caller never finishes before it. */
	#saving: { readonly snapshot: SavedCatalog; readonly token: string; readonly done: Promise<void> } | null = null;
	readonly #unsubscribe: () => void;

	constructor(catalog: CatalogOps, shown: Writable<Shown>) {
		this.#catalog = catalog;
		this.#shown = shown;
		// Another provider's refresh reaches this one through the shared catalog.
		this.#unsubscribe = catalog.shared.subscribe((snapshot) => this.#onShared(snapshot));
		// Not usable until `follow` says so.
		this.#schedule.pause();
	}

	/** Ends the shared-catalog subscription (the object's close). */
	close(): void {
		this.#unsubscribe();
	}

	/** The models shown now (a member's plain read of them). */
	shownNow(): Shown {
		return this.#shown.value;
	}

	/**
	 * Follows the credential's token (`null`: none): the shown list is the token's saved one when it was fetched with
	 * this token, and a check comes when the list is older than it should be (at once with none, or another token's).
	 * The same `token` again changes nothing; the first call always runs.
	 */
	async follow(token: string | null, context: Context): Promise<void> {
		if (this.#followed === token) return;
		this.#followed = token;
		// The runs under way stop: the token followed is another now.
		this.#runs.abort();
		this.#runs = new AbortController();
		if (this.#ended?.aborted === true) this.#runs.abort();
		this.#shown.set(NO_SHOWN);
		this.#applied = null;
		// An old token's save may still be running: it must not mark its snapshot applied for the new one.
		this.#requested = null;
		this.#catalog.keyState?.(token === null ? "missing" : "unknown");
		if (token === null) {
			this.#schedule.dueAt(Number.POSITIVE_INFINITY);
			this.#schedule.pause();
			return;
		}
		this.#schedule.resume();
		const signal = this.#runs.signal;
		await this.#line.run(() => this.#restore(token, signal, context));
	}

	/** Stops the fetches under way, now and to come, once `ended` aborts (the object's end, before Chord drains). */
	endsWith(ended: AbortSignal): void {
		this.#ended = ended;
		ended.addEventListener("abort", () => this.#runs.abort(), { once: true });
	}

	/** Checks whenever one is due, until `context` ends (the object's live routine); failures reported. */
	async schedule(context: Context): Promise<void> {
		await this.#schedule.run(async (run) => {
			const outcome = await this.check(run);
			run.abortSignal?.throwIfAborted();
			if (outcome.kind === "failed") {
				reportError(
					"john.ollamacloud: a model provider's Ollama Cloud models were not refreshed",
					outcome.reason,
					run,
				);
			}
		}, context);
	}

	/**
	 * Checks now, after a run under way: the list fetched with the token followed and saved, bound to it. The token's
	 * change or the object's end stops it; else it runs to its end, bounded by `BUDGET_MS`.
	 */
	check(context: Context, force = false): Promise<CheckOutcome> {
		return this.#line.run(async () => {
			const token = this.#followed;
			if (token === null) return SIGNED_OUT;
			const stopped =
				context.abortSignal === undefined
					? this.#runs.signal
					: AbortSignal.any([this.#runs.signal, context.abortSignal]);
			try {
				await this.#fetchNow(token, stopped, context, force);
			} catch (error: unknown) {
				if (stopped.aborted) return SUPERSEDED;
				// The key never reaches a message: the fetches answer in words of their own.
				const words = wordsOf(error);
				const failure: ModelCatalog = {
					kind: "failed",
					message: providersMessages.message("refreshFailed"),
					details: words,
				};
				// A good list stays listed (and its definitions readable): the failure is carried beside it, so a
				// transient detail loss never hides the models whose details were already fetched.
				const last = listedShownOf(this.#shown.value);
				this.#shown.set(last === null ? { kind: "failed", catalog: failure } : { ...last, failure });
				this.#schedule.dueIn(RETRY_MS);
				return { kind: "failed", reason: words };
			}
			if (stopped.aborted) return SUPERSEDED;
			this.#schedule.dueIn(REFRESH_MS);
			return DONE;
		});
	}

	/** A person's Refresh (its method's run): to its end under no caller's context, its outcome as its words. */
	async refresh(): Promise<null> {
		const outcome = await this.check(BACKGROUND_CONTEXT, true);
		switch (outcome.kind) {
			case "done":
				return null;
			case "signedOut":
				throw ollamacloudError(messages.message("notSignedIn"), "");
			case "superseded":
				throw ollamacloudError(messages.message("signInAgain"), "");
			case "failed":
				// The providers plugin's words for any model provider's failed Refresh.
				throw ollamacloudError(providersMessages.message("refreshFailed"), outcome.reason);
		}
	}

	/**
	 * Shows `snapshot` (and saves it under `token`) once per catalog. Called for this provider's own fetch and for
	 * every other provider's through the shared catalog.
	 */
	async #apply(snapshot: SavedCatalog, token: string): Promise<void> {
		// A save under way for this snapshot is the caller's to wait for: the shared notice starts it for every
		// provider, and a provider's own check must not finish before its own save did.
		if (this.#saving?.snapshot === snapshot && this.#saving.token === token) return this.#saving.done;
		if (this.#applied === snapshot) return;
		let models: AnyModel[];
		try {
			models = usableModels(snapshot.models, "the shared list of an Ollama Cloud model provider");
		} catch (error: unknown) {
			reportError("john.ollamacloud: the shared Ollama Cloud models were not shown", error, BACKGROUND_CONTEXT);
			return;
		}
		this.#requested = { snapshot, token };
		this.#shown.set(listedOf(models, { kind: "refreshed", at: epochOf(snapshot.checkedAt) }));
		this.#schedule.dueAt(snapshot.checkedAt + REFRESH_MS);
		const requested = this.#requested;
		const done = (async () => {
			try {
				await this.#catalog.saveCatalog(token, snapshot, BACKGROUND_CONTEXT);
				// Only the latest request of the token followed marks the snapshot saved; a failed save stays retryable.
				if (this.#requested === requested && this.#followed === token) this.#applied = snapshot;
			} catch (error: unknown) {
				reportError("john.ollamacloud: the shared Ollama Cloud models were not saved", error, BACKGROUND_CONTEXT);
			}
		})();
		this.#saving = { snapshot, token, done };
		await done;
		if (this.#saving?.done === done) this.#saving = null;
	}

	/** Another provider's refresh reached this one through the shared catalog. */
	#onShared(snapshot: SavedCatalog): void {
		const token = this.#followed;
		if (token === null) return;
		void this.#apply(snapshot, token);
	}

	/** The saved list of the token followed shown again (no request), its next check set by its age. */
	async #restore(token: string, signal: AbortSignal, context: Context): Promise<void> {
		let saved: CatalogRow | null;
		try {
			saved = await this.#catalog.catalogNow(context);
		} catch (error: unknown) {
			if (signal.aborted || isChordError(error, "released")) return;
			reportError("john.ollamacloud: a model provider's saved Ollama Cloud models were not read", error, context);
			this.#shown.set({
				kind: "failed",
				catalog: { kind: "failed", message: messages.message("modelsUnlisted"), details: wordsOf(error) },
			});
			this.#schedule.dueIn(RETRY_MS);
			return;
		}
		if (signal.aborted) return;
		const shared = this.#catalog.shared.current;
		if (shared !== null) {
			const newer = saved === null || saved.token !== token || shared.checkedAt > saved.catalog.checkedAt;
			if (newer) {
				// The shared list is the same for every provider: show it and save it under this token too.
				await this.#apply(shared, token);
				await this.#catalog.keyOf(token, context).catch(() => undefined);
				return;
			}
		}
		// No list for the token followed (never fetched, or another token's): a check at once.
		if (saved === null || saved.token !== token) {
			this.#schedule.dueAt(0);
			return;
		}
		try {
			const models = usableModels(saved.catalog.models, "the saved list of an Ollama Cloud model provider");
			this.#applied = saved.catalog;
			this.#shown.set(listedOf(models, { kind: "refreshed", at: epochOf(saved.catalog.checkedAt) }));
			this.#schedule.dueAt(saved.catalog.checkedAt + REFRESH_MS);
			this.#catalog.shared.adopt(saved.catalog);
			// The list may be months old and no check due: the status still needs to know whether the key is there.
			await this.#catalog.keyOf(token, context).catch(() => undefined);
		} catch (error: unknown) {
			if (signal.aborted || isChordError(error, "released")) return;
			reportError("john.ollamacloud: a model provider's saved Ollama Cloud models were not shown", error, context);
			this.#shown.set({
				kind: "failed",
				catalog: { kind: "failed", message: messages.message("modelsUnlisted"), details: wordsOf(error) },
			});
			this.#schedule.dueIn(RETRY_MS);
		}
	}

	/** The list fetched through the Pi's shared catalog with `token`, shown and saved. */
	async #fetchNow(token: string, stopped: AbortSignal, context: Context, force: boolean): Promise<void> {
		const deadline = AbortSignal.timeout(BUDGET_MS);
		const signal = AbortSignal.any([stopped, deadline]);
		const key = await this.#catalog.keyOf(token, context);
		const snapshot = await this.#catalog.shared.fetch(key, signal, force);
		await this.#apply(snapshot, token);
	}
}

/** Runs work one at a time, in the order asked. */
export class Queue {
	#tail: Promise<unknown> = Promise.resolve();

	/** Runs `fn` after every earlier run settled; its result, or its failure (which never stops a later run). */
	run<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#tail.then(fn, fn);
		this.#tail = run.catch(() => undefined);
		return run;
	}
}

/**
 * The models Ollama Cloud offers for a model provider thing now, on the server (`john.ollamacloud.models-offered`):
 * their summaries (`rows`, the rows the kind's `models` list reads), whether they can be listed (`catalog`), when the
 * live list was last fetched (`refreshedAt`: `none` without a sign-in, `never` before the first good fetch), one of
 * them as its definition (plain JSON; `null`: not offered), and a fetch now (`refresh`, refused when the provider has
 * no sign-in, and with its words when it fails). Server code of this plugin only.
 */
export const OllamaOffered = ollamacloudPlugin.local("models-offered", {
	version: 2,
	params: { provider: ProviderId },
	members: {
		rows: ModelRows,
		typed: arr(TypedModelInfo),
		catalog: ModelCatalog,
		refreshedAt: ModelsRefreshedAt,
		keyState: KeyState,
		/** A caller's reading of the key (a request's `authorize`) says what it found, for the status. */
		noteKeyState: method(obj({ token: str(), state: KeyState }), nul()),
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
	},
});

/**
 * The kind's model definitions (`ModelDefinitions`): model `model` of an Ollama Cloud model provider as offered now
 * (`undefined`: not offered now), and its image and classifier models (none the list makes here).
 */
export const OLLAMA_MODEL_DEFINITIONS: ModelDefinitionSource = {
	kind: ModelsKind.name,
	definition: async (thing, model, ctx) => {
		const offered = await ctx.get(OllamaOffered, { provider: thing });
		// The definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
		return ((await offered.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
	},
	typed: async (thing, ctx) => (await ctx.get(OllamaOffered, { provider: thing })).typed.value,
};

/** Serves `OllamaOffered` on `host`: the fetching of each model provider thing's models, and what its members read. */
export function serveOllamaModels(host: FacetHost<PiRoamPrincipal>): void {
	// One shared catalog for every provider thing on this Pi: one network refresh per freshness window, not one each.
	const shared = new SharedCatalogCache();
	const factory: Factory<typeof OllamaOffered, PiRoamPrincipal> = ({ provider }, self) => {
		const store = self.get(OllamaStore, {});
		const secrets = self.get(Secrets, {});
		/** The credential's row watched, its token (or none) derived from it. */
		const row = self.liveQuery(store.tokens.one, { provider }, { first: 1 });
		const tokenOf = self.derive([row], ([{ rows }]): string | null => rows[0]?.token ?? null);
		const shown = self.writable<Shown>(NO_SHOWN);
		const keyState = self.writable<KeyState>("unknown");
		/** `provider`'s saved catalog copy, read and written through the store's tables. */
		const ops: CatalogOps = {
			// The saved catalog copy with the token it was fetched with; the class says whether it is the token followed.
			catalogNow: async (context) => await store.readCatalog({ provider }, context),
			keyOf: keyOf(secrets, provider, (state, token) => {
				if (tokenOf.value === token) keyState.set(state);
			}),
			saveCatalog: (token, catalog, context) =>
				store.saveCatalog({ provider, token, catalog }, context).then(() => undefined),
			keyState: (state) => keyState.set(state),
			shared,
		};
		const models = new OllamaCloudModels(ops, shown);
		self.open(
			(ctx) => {
				// Aborted at the object's end, before Chord drains its work: a hanging check must not hold the drain.
				if (ctx.abortSignal !== undefined) models.endsWith(ctx.abortSignal);
				return models.follow(tokenOf.value, ctx);
			},
			() => models.close(),
		);
		self.on(tokenOf, async ({ value }, ctx) => models.follow(value, ctx));
		self.onLive((ctx) => models.schedule(ctx));
		const sources = [tokenOf, shown] as const;
		return {
			// A token's change that keeps the list (the saved one restored) splices nothing: the rows are the same objects.
			rows: modelRows(
				self,
				self.derive(sources, ([_token, now]) => (now.kind === "listed" ? now.infos : NO_MODELS)),
			),
			typed: self.derive(sources, ([_token, now]) => (now.kind === "listed" ? now.typed : NO_TYPED)),
			catalog: self.derive(sources, ([token, now]): ModelCatalog => {
				if (token === null || now.kind === "none") return LISTED;
				if (now.kind === "failed") return now.catalog;
				// The good list is still shown; the failure goes to Settings (and the status line).
				return now.failure ?? LISTED;
			}),
			refreshedAt: self.derive(sources, ([token, now]): ModelsRefreshedAt => {
				if (token === null) return NOT_REFRESHABLE;
				return listedShownOf(now)?.refreshedAt ?? NOT_REFRESHED;
			}),
			keyState: self.derive([keyState], ([state]) => state),
			noteKeyState: async ({ token, state }) => {
				// An old key's read never overwrites the state of the token followed now.
				if (tokenOf.value === token) keyState.set(state);
				return null;
			},
			definition: async ({ model }) => {
				// Plain JSON (`modelDefinition` made it so; `unknown` in the schema).
				const now = listedShownOf(models.shownNow());
				return (now?.definitions.get(model) ?? null) as JsonValue | null;
			},
			refresh: () => models.refresh(),
		};
	};
	host.serve(OllamaOffered, factory);
}
