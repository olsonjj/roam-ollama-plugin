// The Ollama Cloud model provider in Pi on its Settings face: the status line under the name, the Settings part (its
// models, when they were last refreshed with Refresh models for Manage, Sign in again when it needs one), and its
// prompt cache settings. What the last request met (its key's, the fetches'): the parts say it plainly.

import { Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RefreshIcon,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { ModelsRefreshedRow, ModelsRow, PromptCacheSettings } from "@earendil-works/pi-roam/v1/web/providers";
import type { ModelsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { MODELS_FLOW } from "./web-make.tsx";

/** What the status line reads: the provider's `info`, plain. */
export const STATUS_READ = ["info"] as const;

/** What the Settings part reads: also its models, when they were refreshed and its prompt cache settings. */
export const SETTINGS_READ = ["info", "models", "modelsRefreshedAt", "promptCache"] as const;

/** The status line under the thing's name: signed in, or that it needs a sign-in again. */
export function ModelsStatus({ held }: ThingSettingsProps<typeof ModelsKind, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	const { status } = held.data.info;
	return (
		<Text data-ollamacloud-models-status={status}>
			{t(status === "signedIn" ? "modelsSignedIn" : "modelsSignedOut")}
		</Text>
	);
}

/** The Settings part: see the file's head. */
export function ModelsSettings({ thing, held, readOnly }: ThingSettingsProps<typeof ModelsKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { info, models, modelsRefreshedAt: refreshed, promptCache } = held.data;
	// `none`: models without a sign-in: nothing refreshed, nothing to refresh.
	const refresh = refreshed.kind === "none" || readOnly ? undefined : held.can.manage?.refreshModels;
	const refreshing = useAction(held.can.manage);
	const again = info.status === "signInAgain" && !readOnly ? held.can.manage?.signInAgain : undefined;
	const signing = useAction(held.can.manage);
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<ModelsRow models={models.rows} providerName={info.providerName} />
				<ModelsRefreshedRow
					refresh={
						refresh === undefined
							? undefined
							: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
					}
					refreshedAt={refreshed}
				/>
				{again === undefined ? null : (
					<SignInForm
						flow={MODELS_FLOW}
						Icon={RefreshIcon}
						label={t("signInAgain")}
						name={info.providerName}
						onDone={(attempt) => void signing.run((ctx) => again({ attempt }, ctx))}
						press="row"
					/>
				)}
			</RowList>
			<ErrorLine text={refreshing.error ?? signing.error} />
			{info.catalog.kind === "failed" ? (
				<Text data-ollamacloud-catalog-problem="">
					{text(info.catalog.message)}
					{info.catalog.details === "" ? null : ` (${info.catalog.details})`}
				</Text>
			) : null}
			<PromptCacheSettings
				promptCache={promptCache}
				provider={thing}
				set={readOnly ? undefined : held.can.manage?.setPromptCache}
			/>
		</Stack>
	);
}
