# Ollama Cloud

Ollama Cloud's models in Pi: one sign-in with your ollama.com API key, and the live model catalog from ollama.com — prices, thinking levels, context windows and vision support included.

## What it does

- **One sign-in.** Add an Ollama Cloud model provider with your ollama.com API key (ollama.com → Keys). The key is kept in this Pi's Secrets: it is never sent to a page, never logged, and used only for requests to ollama.com.
- **The live catalog.** The model list comes from ollama.com's `/v1/models`, and each model's capabilities and context length from `/api/show`. Only models that can carry a Pi conversation (the tools capability) are offered, so embedding and image-only models are left out.
- **The right metadata.** models.dev's pricing and output limits are baked in for the models it knows and their `:tag` variants; capabilities, context length and thinking levels come live from `/api/show`, with the verified reasoning table as a fallback where the field is absent, and live probing overriding the field where a model can't turn thinking off. A model the tables don't know keeps conservative defaults (no cost, 32k output, standard thinking levels) instead of disappearing.
- **Kept current.** The list is saved, so a restart shows it at once. A check runs when the saved list is more than four hours old (and then every four hours), a failed check retries after 15 minutes, and **Refresh models** on the provider's page checks now. Every Ollama Cloud provider on the Pi shares one catalog, so a Pi with several fetches one set of requests, and a refresh of one updates them all.
- **Built for Ollama Cloud's API.** Requests go to `https://ollama.com/v1` through pi-ai's OpenAI-compatible request code, with the provider's supported flags set explicitly.

## Install

Pi Roam installs plugins from a git repository, an npm package or a folder. With a Pi running:

```sh
pi-roam plugin install https://github.com/olsonjj/roam-ollama-plugin.git
```

Or open the Pi's **Plugins** page and choose **Add plugin** with the same source. On a machine whose Pis share `~/.config/pi/plugins`, you can instead clone the repository there (one folder per plugin).

The plugin requires Pi Roam's `pi.auth`, `pi.secrets`, `pi.sign-in` and `pi.providers` plugins.

## Use

1. In a session, open **+ New** and choose **Ollama Cloud** (in a session's + New it is under **Configuration**).
2. Enter your ollama.com API key to finish the sign-in, then **Make**.
3. Pick a model (for example `glm-5.3-flash`) from the **Ollama Cloud** section of the model picker. The provider's Settings page shows the models, when they were last refreshed, **Refresh models**, and **Sign in again**.

Only a person makes the provider or replaces its key; an agent asks for one to be made.

## Documentation

Pi Roam's plugin documentation: [the plugin guide](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/plugins.md) and [writing your own plugin](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/writing-plugins.md).

## Develop

Requires Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run check` runs TypeScript, Biome and `pi-roam plugin check`; the tests cover the thinking-level table and the catalog assembled from ollama.com's two endpoints.

## Layout

- `plugin.json`, `plugin.ts` — the plugin's identity and the names it makes.
- `contract.ts` — the `Ollama Cloud` model provider kind under `pi.providers.model-provider`; `own.ts` — the provider id, name and addresses the facets share.
- `flow.ts` — its sign-in flow: one method, a typed API key.
- `server.ts` — the kind's server object, its key's adoption into Secrets, its store and the model definitions.
- `models.ts` — the catalog's fetching, saving, restoring and its schedule; `shared-catalog.ts` — the one live catalog every provider thing shares.
- `catalog-fetch.ts`, `generated.ts`, `thinking-levels.ts` — the live source readers and the static metadata tables.
- `worker.ts` — the request code: pi-ai's OpenAI-completions implementation.
- `web.tsx`, `web-make.tsx`, `web-settings.tsx` — the make step, status line and Settings part.
- `test/` — the tests.
