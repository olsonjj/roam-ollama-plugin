// The kind on a real Pi Roam server: a person's finished sign-in makes the provider, its key is kept in Secrets,
// and the provider's own authorize gives a request its Bearer. The store and the key's custody are exercised
// through the real hooks, not stand-ins.

import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ModelsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let copy: string;
beforeEach(async () => {
	// The plugin as a source install holds it: no node_modules inside the plugin folder. (The test server discovers
	// the folders around it, and a checkout's node_modules holds Pi Roam's own plugins, which must not be nested.)
	copy = await mkdtemp(join(tmpdir(), "ollama-cloud-plugin-"));
	await cp(ROOT, copy, {
		recursive: true,
		filter: (source) => basename(source) !== "node_modules" && basename(source) !== ".git",
	});
	t = await testServer({ plugins: [copy] }, context);
});
afterEach(async () => {
	await t?.close(context);
	await rm(copy, { recursive: true, force: true });
});

it("makes the provider with a person's sign-in, keeps the key, and authorizes with it", async () => {
	const maker = await owner(t, context);
	const made = await t.host.root(async (ctx) => {
		// Pi's file vault, a `one` thing, is made when its kind registers: a put before it is refused.
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const signIns = await ctx.get(CredentialSignIns, { person: maker.person });
		const attempt = await signIns.hold(
			{ flow: flowOf(ModelsKind), credential: { type: "api_key", key: "sk-test-key" } },
			ctx,
		);
		const { thing } = await makeThing(
			things,
			ModelsKind,
			{
				workspace: pi,
				name: "Ollama Cloud",
				input: { attempt },
				by: { kind: "person", person: maker.person },
			},
			ctx,
		);
		const provider = await ctx.get(ModelsKind.contract, { workspace: pi, thing });
		const answer = await provider.authorize!({}, ctx);
		await until(provider.info, (info) => info.status === "signedIn", within("the provider's status", ctx));
		// The secret gone out from under the token row: the status says a sign-in again, not "signed in".
		const secrets = await ctx.get(Secrets, {});
		await secrets.keepOnly({ thing }, ctx);
		await assert.rejects(provider.refreshModels!({}, ctx));
		await until(
			provider.info,
			(info) => info.status === "signInAgain",
			within("the status after the key was gone", ctx),
		);
		return { thing, answer, status: provider.info.value.status };
	}, context);
	assert.deepEqual(made.answer, { auth: { apiKey: "sk-test-key" } });
	assert.equal(made.status, "signInAgain");
});
