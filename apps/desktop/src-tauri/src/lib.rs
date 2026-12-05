use invoice_agent::agui::{AgUiEvent, CardAction};
use tauri::ipc::Channel;

#[tauri::command]
fn start_turn(prompt: String, on_event: Channel<AgUiEvent>) -> Result<(), String> {
    let run_id = "run_tauri_01".to_string();
    on_event
        .send(AgUiEvent::RunStarted {
            run_id: run_id.clone(),
            thread_id: "thread_tauri_01".to_string(),
        })
        .map_err(|e| e.to_string())?;
    on_event
        .send(AgUiEvent::TextMessageContent {
            message_id: "msg_01".to_string(),
            delta: format!("已收到指令：「{prompt}」，正在连接本地账本与 Agent 运行时..."),
        })
        .map_err(|e| e.to_string())?;
    on_event
        .send(AgUiEvent::RunFinished { run_id })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn submit_card_action(action: CardAction, on_event: Channel<AgUiEvent>) -> Result<(), String> {
    on_event
        .send(AgUiEvent::TextMessageContent {
            message_id: "msg_action".to_string(),
            delta: format!("已处理卡片 {} 的操作：{}", action.card_id, action.action),
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![start_turn, submit_card_action])
        .run(tauri::generate_context!());
}
