// The plugin's store on the server: which model provider thing holds which Secrets token, and each thing's saved
// catalog (the last good live list, kept so a Pi restart shows the models again before the next check). The secret's
// bytes never enter this file's objects: the token is opaque, decoded at its one use (the catalog fetch), and the
// token's custody is swept here (`keepOnly`) as the model providers' store sweeps theirs.

import {
	eq,
	type FacetHost,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	type ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { AccountCatalog } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { ollamacloudPlugin } from "./plugin.ts";

/** Provider id column (columns carry no bounds: the arguments' schemas check them). */
const ProviderColumn = str<ThingId>();

/** One model provider's row: its model provider thing's id (`provider`) and its credential's Secrets token. */
export const TokenRowSchema = obj({ provider: ProviderColumn, token: str({ min: 1 }) });

/** One row (see `TokenRowSchema`). */
export type CredentialRow = Static<typeof TokenRowSchema>;

/** One model provider's saved catalog copy: the token the fetch used it with, and the catalog. */
const CatalogRowSchema = obj({
	provider: ProviderColumn,
	token: str({ min: 1 }),
	catalog: AccountCatalog,
});

/** One row (see `CatalogRowSchema`). */
export type CatalogRow = Static<typeof CatalogRowSchema>;

/** The saved catalog as plain JSON (pi-ai's model objects, checked at the restore's use). */
export type SavedCatalog = Static<typeof AccountCatalog>;

export const Tokens = ollamacloudPlugin.table("model-provider-tokens", {
	version: 1,
	columns: { provider: ProviderColumn, token: str() },
	key: ["provider"],
});

export const Catalogs = ollamacloudPlugin.table("model-provider-catalogs", {
	version: 1,
	columns: { provider: ProviderColumn, token: str(), catalog: json(AccountCatalog, { version: 1 }) },
	key: ["provider"],
});

/**
 * The plugin's store (`john.ollamacloud.store`), server code of the plugin only: one row per model provider thing (its
 * credential token), each thing's saved catalog copy, and the setters. A catalog is bound to its token at the save, and
 * a stale copy (of a token the provider no longer holds) is swept at the open.
 */
export const OllamaStore = ollamacloudPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Model provider `provider`'s credential token (`one`); and its saved catalog copy (`catalogs`). */
		tokens: queries(TokenRowSchema, { one: obj({ provider: ProviderColumn }) }),
		catalogs: queries(CatalogRowSchema, { one: obj({ provider: ProviderColumn }) }),
		/** Model provider `provider`'s credential token set to `token`: the row written. */
		save: method(obj({ provider: ProviderColumn, token: str({ min: 1 }) }), nul()),
		/** Model provider `provider`'s token and saved catalog dropped (its Secrets swept at the open). */
		drop: method(obj({ provider: ProviderColumn }), nul()),
		/** Model provider `provider`'s saved catalog copy, with the token it was fetched with (`null`: none). */
		readCatalog: method(obj({ provider: ProviderColumn }), union([CatalogRowSchema, nul()])),
		/** Model provider `provider`'s saved catalog copy for `token` set to `catalog`. */
		saveCatalog: method(obj({ provider: ProviderColumn, token: str({ min: 1 }), catalog: AccountCatalog }), nul()),
		dropCatalog: method(obj({ provider: ProviderColumn }), nul()),
	},
});

/** Serves the store on `host`: its tables answered, its writes in transactions, its tokens' custody swept. */
export function serveOllamaStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(OllamaStore, (_params, self) => {
		const tokens = self.table(Tokens);
		const catalogs = self.table(Catalogs);
		const secrets = self.get(Secrets, {});
		self.open(
			async (ctx) => {
				// Every secret of a provider but its row's token goes (one a sign-in cancelled meanwhile put too).
				for await (const { provider, token } of tokens.rows(query(Tokens), ctx)) {
					if (token !== "") await secrets.keepOnly({ thing: provider, tokens: [token] }, ctx);
				}
				// A catalog saved for a token the provider no longer holds goes (a sign-in again left it).
				const stale: ThingId[] = [];
				for await (const { provider, token } of catalogs.rows(query(Catalogs), ctx)) {
					const row = await self.tx((tx) => tx.get(tokens, { provider }), ctx);
					if (row === undefined || row.token !== token) stale.push(provider);
				}
				if (stale.length > 0) {
					await self.tx(async (tx) => {
						for (const provider of stale) tx.delete(catalogs, { provider });
					}, ctx);
				}
			},
			() => {},
		);
		return {
			tokens: self.queries(
				tokens,
				{ map: (row) => row },
				{ one: ({ provider }) => query(Tokens).where((row) => eq(row.provider, provider)) },
			),
			catalogs: self.queries(
				catalogs,
				{ map: (row) => row },
				{ one: ({ provider }) => query(Catalogs).where((row) => eq(row.provider, provider)) },
			),
			readCatalog: ({ provider }, ctx) =>
				self.tx(async (tx) => {
					const saved = await tx.get(catalogs, { provider });
					return saved ?? null;
				}, ctx),
			save: ({ provider, token }, ctx) =>
				self
					.tx(async (tx) => {
						tx.put(tokens, { provider, token });
					}, ctx)
					.then(() => secrets.keepOnly({ thing: provider, tokens: [token] }, ctx)),
			drop: ({ provider }, ctx) =>
				self
					.tx(async (tx) => {
						tx.delete(tokens, { provider });
						tx.delete(catalogs, { provider });
					}, ctx)
					.then(() => secrets.keepOnly({ thing: provider }, ctx)),
			saveCatalog: ({ provider, token, catalog }, ctx) =>
				self
					.tx(async (tx) => {
						tx.put(catalogs, { provider, token, catalog });
					}, ctx)
					.then(() => null),
			dropCatalog: ({ provider }, ctx) =>
				self
					.tx(async (tx) => {
						tx.delete(catalogs, { provider });
					}, ctx)
					.then(() => null),
		};
	});
}
