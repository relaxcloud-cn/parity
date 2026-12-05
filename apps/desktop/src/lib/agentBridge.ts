import type { AgUiEvent, CardAction } from "../types/agui";
import { buildFollowupDemoEvents, buildInitialDemoEvents } from "./demoStream";

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in (window as TauriWindow);
}

export async function runAgentTurn(
  prompt: string,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  if (isTauriRuntime()) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    const channel = new Channel<AgUiEvent>();
    channel.onmessage = onEvent;
    await invoke("start_turn", { prompt, onEvent: channel });
    return;
  }

  for (const ev of buildInitialDemoEvents(prompt)) {
    onEvent(ev);
  }
}

export async function sendCardAction(
  action: CardAction,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  if (isTauriRuntime()) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    const channel = new Channel<AgUiEvent>();
    channel.onmessage = onEvent;
    await invoke("submit_card_action", { action, onEvent: channel });
    return;
  }

  for (const ev of buildFollowupDemoEvents(action)) {
    onEvent(ev);
  }
}
