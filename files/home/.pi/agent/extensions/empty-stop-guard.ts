// Some gateways (the ILaaS load-balanced pool in particular) occasionally
// answer a request with a 200, a finish_reason of "stop" and zero content.
// pi-ai maps that to a clean assistant stop with an empty message, so the
// agent loop ends silently mid-task. This extension detects such a turn,
// drops the empty message from the context, and asks for one more provider
// request, up to a bounded number of consecutive empty stops.
//
// It also catches "length" stops (output cut off by the token limit) that
// carry no tool call: the partial message is kept — it is real progress —
// and one continuation request is asked for.
//
// Every turn that ends without a tool call is logged to
// ~/.pi/agent/stops.log so an unexpected stop can be classified afterwards:
// empty stop, token-limit truncation, or the model declaring the task done
// early (which no heuristic can catch reliably).
import { appendFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Consecutive retried stops before giving up. A healthy provider should
// never produce one, so the bound only limits a persistently broken backend.
const MAX_RETRIES = 3;
const LOG_PATH = join(homedir(), ".pi", "agent", "stops.log");

interface Block {
	type: string;
	text?: string;
	thinking?: string;
}

export default function (pi: ExtensionAPI) {
	let consecutiveEmptyStops = 0;
	let consecutiveLengthStops = 0;
	const resetCounters = () => {
		consecutiveEmptyStops = 0;
		consecutiveLengthStops = 0;
	};

	pi.on("turn_end", (event) => {
		const message = event.message;
		if (message.role !== "assistant") return;
		if (event.outcome !== "completed") {
			resetCounters();
			return;
		}
		const content: Block[] = Array.isArray(message.content) ? message.content : [];
		if (content.some((block) => block.type === "toolCall")) {
			// The loop keeps going on its own; nothing to guard.
			resetCounters();
			return;
		}

		const text = content
			.filter((block) => block.type === "text")
			.map((block) => block.text ?? "")
			.join("")
			.trim();

		// A turn that ends without a tool call is where silent stops happen.
		// Log every one so an unexpected stop can be classified afterwards.
		const logStop = (action: string) => {
			const thinking = content
				.filter((block) => block.type === "thinking")
				.map((block) => block.thinking ?? "")
				.join("");
			const entry = {
				ts: new Date().toISOString(),
				stop: message.stopReason,
				raw: message.rawStopReason ?? null,
				text: text.length,
				thinking: thinking.length,
				output: message.usage?.output ?? 0,
				reasoning: message.usage?.reasoning ?? 0,
				durationMs: message.durationMs ?? null,
				action,
				textTail: text.slice(-160),
			};
			appendFile(LOG_PATH, `${JSON.stringify(entry)}\n`).catch(() => {});
		};

		if (message.stopReason === "length") {
			// Output cut off by the token limit. Keep the partial message: it
			// is real progress the model can continue from.
			consecutiveLengthStops += 1;
			const retry = consecutiveLengthStops <= MAX_RETRIES;
			logStop(retry ? "retry-length" : "give-up-length");
			if (!retry) return;
			return {
				entries: [
					...event.entries,
					{
						type: "custom_message",
						customType: "stop-guard",
						content: "Your previous response was cut off by the token limit. Continue exactly where you left off.",
						display: true,
					},
				],
				continue: true,
			};
		}

		if (text.length > 0) {
			// The model produced a visible answer and stopped. If the task
			// was not actually done, that is a premature "done" — model
			// behaviour no heuristic can catch. Log it and let the turn end.
			logStop("none");
			resetCounters();
			return;
		}

		// No tool call, no visible text: an empty or thinking-only stop.
		// Drop the message so no provider ever sees it, and retry.
		consecutiveEmptyStops += 1;
		const retry = consecutiveEmptyStops <= MAX_RETRIES;
		logStop(retry ? "retry-empty" : "give-up-empty");
		if (!retry) return;
		return {
			entries: [
				...event.entries,
				{ type: "context_edit", targetId: event.messageEntryId, replacement: null },
				{
					type: "custom_message",
					customType: "stop-guard",
					content: "The provider returned an empty response. Continue where you left off.",
					display: true,
				},
			],
			continue: true,
		};
	});
}
