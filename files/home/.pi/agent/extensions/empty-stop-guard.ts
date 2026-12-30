// Some gateways (the ILaaS load-balanced pool in particular) occasionally
// answer a request with a 200, a finish_reason of "stop" and zero content.
// pi-ai maps that to a clean assistant stop with an empty message, so the
// agent loop ends silently mid-task. This extension detects such a turn,
// drops the empty message from the context, and asks for one more provider
// request, up to a bounded number of consecutive empty stops.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Consecutive empty stops before giving up. A healthy provider should never
// produce one, so the bound only limits a persistently broken backend.
const MAX_EMPTY_RETRIES = 3;

interface Block {
	type: string;
	text?: string;
}

export default function (pi: ExtensionAPI) {
	let consecutiveEmptyStops = 0;

	pi.on("turn_end", (event) => {
		const message = event.message;
		if (message.role !== "assistant") return;

		// A turn is a dead end when the provider stopped (not aborted, not an
		// error, not a tool call) and produced no visible text. Thinking-only
		// stops count too: they carry no progress either.
		if (event.outcome !== "completed") {
			consecutiveEmptyStops = 0;
			return;
		}
		const content: Block[] = Array.isArray(message.content) ? message.content : [];
		const hasProgress = content.some(
			(block) => block.type === "toolCall" || (block.type === "text" && (block.text ?? "").trim().length > 0),
		);
		if (hasProgress) {
			consecutiveEmptyStops = 0;
			return;
		}

		consecutiveEmptyStops += 1;
		if (consecutiveEmptyStops > MAX_EMPTY_RETRIES) return;

		// Replace the empty assistant message so no provider ever sees it,
		// and continue with one more request.
		return {
			entries: [
				...event.entries,
				{ type: "context_edit", targetId: event.messageEntryId, replacement: null },
				{
					type: "custom_message",
					customType: "empty-stop-guard",
					content: "The provider returned an empty response. Continue where you left off.",
					display: true,
				},
			],
			continue: true,
		};
	});
}
