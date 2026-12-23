// The plugin's texts people read: its ticks' labels, the kind's title, the make's, the status, the sign-in and the
// catalog's words.

import { ollamacloudPlugin } from "./plugin.ts";

export const messages = ollamacloudPlugin.messages({
	en: {
		plugin: "Ollama Cloud",
		modelsKind: "Ollama Cloud",
		modelProvider: "Model provider",
		tickRead: "Read",
		tickUse: "Use",
		tickManage: "Manage",
		keyLabel: "API key",
		keyUnavailable: "The key of this model provider can't be read right now; try again in a moment.",
		keyPrompt:
			"Your ollama.com API key is kept in this Pi's Secrets, never sent to a page and never logged. Find or create one at ollama.com → Keys.",
		signInAgain: "Sign in again",
		finishSignIn: "Finish the sign-in",
		modelsSignedIn: "Signed in to Ollama Cloud",
		modelsSignedOut: "Not signed in to Ollama Cloud",
		notSignedIn: "Sign in to Ollama Cloud first.",
		keyGone: "The key of this model provider is not in this Pi's Secrets any more; sign in again.",
		modelsUnlisted: "The models saved for this model provider can't be shown.",
	},
	de: {
		plugin: "Ollama Cloud",
		modelsKind: "Ollama Cloud",
		modelProvider: "Modellanbieter",
		tickRead: "Lesen",
		tickUse: "Verwenden",
		tickManage: "Verwalten",
		keyLabel: "API-Schlüssel",
		keyUnavailable:
			"Der Schlüssel dieses Modellanbieters kann gerade nicht gelesen werden; versuche es gleich noch einmal.",
		keyPrompt:
			"Dein ollama.com-API-Schlüssel bleibt in den Secrets dieses Pi, wird an keine Seite gesendet und nie protokolliert. Erstelle oder finde einen unter ollama.com → Keys.",
		signInAgain: "Erneut anmelden",
		finishSignIn: "Anmeldung abschließen",
		modelsSignedIn: "Bei Ollama Cloud angemeldet",
		modelsSignedOut: "Nicht bei Ollama Cloud angemeldet",
		notSignedIn: "Melde dich zuerst bei Ollama Cloud an.",
		keyGone: "Der Schlüssel dieses Modellanbieters ist nicht mehr in den Secrets dieses Pi; melde dich erneut an.",
		modelsUnlisted: "Die gespeicherten Modelle dieses Modellanbieters lassen sich nicht anzeigen.",
	},
});
