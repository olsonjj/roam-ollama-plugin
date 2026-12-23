// The Ollama Cloud Make step, over Auth's shared sign-in form: only a sign-in started here enables Make. The frame
// owns the creation; the server adopts the key in its `making` hook.

import type { InputOf } from "@earendil-works/pi-roam/v1";
import { type AttemptId, type FlowName, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { type MakeProps, RowNote, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { type ComponentType, useState } from "react";
import { ModelsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The kind's Make step, signing in through `flow` (its kind's); see the file's head. */
export function modelsMake(flow: FlowName): ComponentType<MakeProps<InputOf<typeof ModelsKind>>> {
	return function ModelsMake({ onState, blocked }) {
		const { t } = useMessages(messages);
		const [done, setDone] = useState<AttemptId | undefined>(undefined);
		useMakeState(
			onState,
			() =>
				done === undefined
					? { kind: "missing", line: t("finishSignIn") }
					: { kind: "ready", input: { attempt: done } },
			[done, t],
		);
		return (
			<div data-ollamacloud-make={blocked ? "blocked" : ""} inert={blocked}>
				<RowNote>{t("keyPrompt")}</RowNote>
				<SignInResume value="started-here">
					<SignInForm
						flow={flow}
						name={t("modelsKind")}
						onDone={setDone}
						onUndone={() => setDone(undefined)}
						press="choices"
					/>
				</SignInResume>
			</div>
		);
	};
}

/** The kind's flow (its sign-in named as the kind). */
export const MODELS_FLOW = flowOf(ModelsKind);
