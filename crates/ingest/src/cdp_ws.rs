use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const MAX_FRAME_BYTES: usize = 24 * 1024 * 1024;
const WS_MASK_KEY: [u8; 4] = [0x37, 0xfa, 0x21, 0x3d];

/// 仅限本机 `127.0.0.1` 的轻量 Chrome `DevTools` Protocol (CDP) WebSocket 客户端
pub(crate) struct CdpConn {
    stream: TcpStream,
    buf: Vec<u8>,
    next_id: u64,
}

fn parse_local_ws_url(ws_url: &str) -> Option<(String, String)> {
    let rest = ws_url.strip_prefix("ws://")?;
    let (host_port, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    if !host_port.starts_with("127.0.0.1:") && !host_port.starts_with("localhost:") {
        return None;
    }
    Some((host_port.to_string(), path.to_string()))
}

impl CdpConn {
    pub(crate) async fn connect(ws_url: &str) -> Option<Self> {
        let (host_port, path) = parse_local_ws_url(ws_url)?;
        let mut stream =
            tokio::time::timeout(Duration::from_secs(4), TcpStream::connect(&host_port))
                .await
                .ok()?
                .ok()?;
        let req = format!(
            "GET {path} HTTP/1.1\r\n\
             Host: {host_port}\r\n\
             Upgrade: websocket\r\n\
             Connection: Upgrade\r\n\
             Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
             Sec-WebSocket-Version: 13\r\n\r\n"
        );
        stream.write_all(req.as_bytes()).await.ok()?;
        stream.flush().await.ok()?;

        let mut buf = Vec::with_capacity(1024);
        let mut tmp = [0u8; 1024];
        let header_end = loop {
            let n = tokio::time::timeout(Duration::from_secs(4), stream.read(&mut tmp))
                .await
                .ok()?
                .ok()?;
            if n == 0 {
                return None;
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos + 4;
            }
            if buf.len() > 16 * 1024 {
                return None;
            }
        };
        let header = String::from_utf8_lossy(&buf[..header_end]);
        if !header.starts_with("HTTP/1.1 101") {
            return None;
        }
        let leftover = buf.split_off(header_end);
        Some(Self {
            stream,
            buf: leftover,
            next_id: 1,
        })
    }

    pub(crate) async fn send_cmd(&mut self, method: &str, params: Value) -> Option<u64> {
        let id = self.next_id;
        self.next_id = self.next_id.saturating_add(1);
        let payload =
            serde_json::to_vec(&json!({ "id": id, "method": method, "params": params })).ok()?;
        self.write_masked_frame(0x81, &payload).await?;
        Some(id)
    }

    async fn write_masked_frame(&mut self, first_byte: u8, payload: &[u8]) -> Option<()> {
        let len = payload.len();
        let mut frame = Vec::with_capacity(len + 14);
        frame.push(first_byte);
        if len < 126 {
            #[allow(clippy::cast_possible_truncation)]
            frame.push(0x80 | (len as u8));
        } else if let Ok(len16) = u16::try_from(len) {
            frame.push(0x80 | 0x7e);
            frame.extend_from_slice(&len16.to_be_bytes());
        } else {
            frame.push(0x80 | 0x7f);
            frame.extend_from_slice(&(len as u64).to_be_bytes());
        }
        frame.extend_from_slice(&WS_MASK_KEY);
        for (i, &b) in payload.iter().enumerate() {
            frame.push(b ^ WS_MASK_KEY[i & 3]);
        }
        self.stream.write_all(&frame).await.ok()?;
        self.stream.flush().await.ok()?;
        Some(())
    }

    async fn read_exact_buffered(&mut self, need: usize) -> Option<Vec<u8>> {
        let mut tmp = [0u8; 4096];
        while self.buf.len() < need {
            let n = self.stream.read(&mut tmp).await.ok()?;
            if n == 0 {
                return None;
            }
            self.buf.extend_from_slice(&tmp[..n]);
        }
        let rest = self.buf.split_off(need);
        let out = std::mem::replace(&mut self.buf, rest);
        Some(out)
    }

    async fn recv_raw_frame(&mut self) -> Option<(bool, u8, Vec<u8>)> {
        let hdr = self.read_exact_buffered(2).await?;
        let fin = (hdr[0] & 0x80) != 0;
        let opcode = hdr[0] & 0x0f;
        let masked = (hdr[1] & 0x80) != 0;
        let len_code = hdr[1] & 0x7f;
        let payload_len = match len_code {
            126 => {
                let ext = self.read_exact_buffered(2).await?;
                usize::from(u16::from_be_bytes([ext[0], ext[1]]))
            }
            127 => {
                let ext = self.read_exact_buffered(8).await?;
                let raw = u64::from_be_bytes([
                    ext[0], ext[1], ext[2], ext[3], ext[4], ext[5], ext[6], ext[7],
                ]);
                usize::try_from(raw).ok()?
            }
            n => usize::from(n),
        };
        if payload_len > MAX_FRAME_BYTES {
            return None;
        }
        let mask_key = if masked {
            let m = self.read_exact_buffered(4).await?;
            Some([m[0], m[1], m[2], m[3]])
        } else {
            None
        };
        let mut payload = self.read_exact_buffered(payload_len).await?;
        if let Some(key) = mask_key {
            for (i, b) in payload.iter_mut().enumerate() {
                *b ^= key[i & 3];
            }
        }
        Some((fin, opcode, payload))
    }

    pub(crate) async fn recv_json(&mut self, timeout: Duration) -> Option<Value> {
        tokio::time::timeout(timeout, self.recv_json_inner())
            .await
            .ok()
            .flatten()
    }

    async fn recv_json_inner(&mut self) -> Option<Value> {
        let mut assembled = Vec::new();
        loop {
            let (fin, opcode, payload) = self.recv_raw_frame().await?;
            match opcode {
                0x8 => return None,
                0x9 => {
                    let _ = self.write_masked_frame(0x8a, &payload).await;
                }
                0x0 | 0x1 => {
                    assembled.extend_from_slice(&payload);
                    if assembled.len() > MAX_FRAME_BYTES {
                        return None;
                    }
                    if fin {
                        return serde_json::from_slice(&assembled).ok();
                    }
                }
                _ => {}
            }
        }
    }

    pub(crate) async fn call(
        &mut self,
        method: &str,
        params: Value,
        timeout: Duration,
        on_event: &mut impl FnMut(&Value),
    ) -> Option<Value> {
        let id = self.send_cmd(method, params).await?;
        let deadline = tokio::time::Instant::now() + timeout;
        while let Some(rem) = deadline.checked_duration_since(tokio::time::Instant::now()) {
            let msg = self.recv_json(rem).await?;
            if msg.get("id").and_then(Value::as_u64) == Some(id) {
                return msg.get("result").cloned();
            }
            on_event(&msg);
        }
        None
    }
}

/// 标准 Base64 解码（用于解析 CDP `Network.getResponseBody` 返回的二进制载荷）
pub(crate) fn decode_base64(input: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits: u8 = 0;
    for b in input.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\n' | b'\r' | b' ' | b'\t' => continue,
            _ => return None,
        };
        acc = (acc << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            #[allow(clippy::cast_possible_truncation)]
            out.push((acc >> bits) as u8);
        }
    }
    Some(out)
}
