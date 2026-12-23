// The plugin's web facet: the kind's page (its title, the Ollama Cloud mark, its Make over the kind's sign-in, its
// status line and Settings part), and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CloudIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ModelsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { MODELS_FLOW, modelsMake } from "./web-make.tsx";
import { ModelsSettings, ModelsStatus, SETTINGS_READ, STATUS_READ } from "./web-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, ModelsKind, {
		title: messages.message("modelsKind"),
		icon: CloudIcon,
		views: [],
		configuration: true,
		make: { component: modelsMake(MODELS_FLOW) },
		status: { component: ModelsStatus, read: STATUS_READ },
		settings: { component: ModelsSettings, read: SETTINGS_READ },
	});
	self.contribute(Translations, messages.translations);
});
