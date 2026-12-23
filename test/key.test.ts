// The key's reading from Secrets: a usable key, a vault that fails now (retryable), a value that is gone for good,
// and a stored credential that is not one. No key bytes reach an error.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type Context, PluginError, type Problem, type Reference } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type KeyState, keyOf } from "../models.ts";

const PROVIDER = "provider" as ProviderId;

/** A Secrets reference whose `get` answers (or refuses) as given. */
function secretsWith(get: () => Promise<Uint8Array>): Reference<typeof Secrets> {
	return { get } as unknown as Reference<typeof Secrets>;
}

/** The problem of `error` (what a member's refusal carries). */
function problemOf(error: unknown): Problem {
	assert.ok(error instanceof PluginError);
	return error.details as Problem;
}

test("a usable key is read and reported with its token", async () => {
	const seen: [KeyState, string][] = [];
	const read = keyOf(
		secretsWith(async () => new TextEncoder().encode(JSON.stringify({ type: "api_key", key: "sk-test" }))),
		PROVIDER,
		(state, token) => seen.push([state, token]),
	);
	assert.equal(await read("token", {} as Context), "sk-test");
	assert.deepEqual(seen, [["usable", "token"]]);
});

test("a vault failing now is retryable, not a key gone", async () => {
	const states: KeyState[] = [];
	const read = keyOf(
		secretsWith(async () => {
			throw new PluginError("pi.secrets.vault-failed", "the vault failed");
		}),
		PROVIDER,
		(state) => states.push(state),
	);
	await assert.rejects(read("token", {} as Context), (error: unknown) => {
		assert.equal(problemOf(error).message.key, "keyUnavailable");
		return true;
	});
	assert.deepEqual(states, ["unavailable"]);
});

test("a value Secrets no longer has is a key gone", async () => {
	const states: KeyState[] = [];
	const read = keyOf(
		secretsWith(async () => {
			throw new PluginError("pi.secrets.item-missing", "no such item");
		}),
		PROVIDER,
		(state) => states.push(state),
	);
	await assert.rejects(read("token", {} as Context), (error: unknown) => {
		assert.equal(problemOf(error).message.key, "keyGone");
		return true;
	});
	assert.deepEqual(states, ["missing"]);
});

test("a stored credential that is not JSON is a key gone, without quoting it", async () => {
	const read = keyOf(
		secretsWith(async () => new TextEncoder().encode("sk-secret-not-json")),
		PROVIDER,
	);
	await assert.rejects(read("token", {} as Context), (error: unknown) => {
		const problem = problemOf(error);
		assert.equal(problem.message.key, "keyGone");
		assert.equal(JSON.stringify(problem).includes("sk-secret-not-json"), false);
		return true;
	});
});
