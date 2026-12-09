use invoice_ingest::cdp_fetch::{extract_doc_urls_from_json, fetch_invoice_with_cdp};
use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

#[test]
fn extract_doc_urls_from_json_handles_nuonuo_and_baiwang_payloads() {
    let payload = json!({
        "code": "0000",
        "result": {
            "logoUrl": "https://cdn.example.com/logo.png",
            "ofdUrl": "https://oss.aliyuncs.com/inv/sample.ofd?sign=abc",
            "pdfUrl": "https://oss.aliyuncs.com/inv/sample.pdf?sign=xyz",
            "appDownloadUrl": "https://cdn.example.com/app.apk"
        }
    });
    let mut urls = Vec::new();
    extract_doc_urls_from_json(&payload, &mut urls);
    assert_eq!(urls.len(), 2);
    assert!(urls[0].contains("sample.pdf"), "PDF should be prioritized");
    assert!(urls[1].contains("sample.ofd"));
}

fn build_mock_http_response(path: &str, port: u16) -> Vec<u8> {
    let pdf_body = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n";
    let html_body = r#"<!doctype html><html><body><div id="root"></div><script>
fetch('/api/detail').then(r=>r.json()).then(()=>{
  const b=document.createElement('button');b.textContent='下载PDF';
  b.onclick=()=>{const a=document.createElement('a');a.href='/download/invoice.pdf';a.download='invoice.pdf';document.body.appendChild(a);a.click();};
  document.getElementById('root').appendChild(b);
});
</script></body></html>"#;

    if path == "/api/detail" {
        let json_body = format!(r#"{{"pdfUrl":"https://inv.jss.com.cn/signed/mock_{port}.pdf"}}"#);
        return format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            json_body.len(),
            json_body
        )
        .into_bytes();
    }
    if path == "/download/invoice.pdf" {
        let mut hdr = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"invoice.pdf\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            pdf_body.len()
        )
        .into_bytes();
        hdr.extend_from_slice(pdf_body);
        return hdr;
    }
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html_body.len(),
        html_body
    )
    .into_bytes()
}

async fn spawn_mock_invoice_server() -> anyhow::Result<(u16, JoinHandle<()>)> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let handle = tokio::spawn(async move {
        for _ in 0..8 {
            let Ok((mut sock, _)) = listener.accept().await else {
                break;
            };
            let mut buf = [0u8; 2048];
            let n = sock.read(&mut buf).await.unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..n]);
            let path = req
                .lines()
                .next()
                .and_then(|l| l.split_whitespace().nth(1))
                .unwrap_or("/");
            let _ = sock.write_all(&build_mock_http_response(path, port)).await;
            let _ = sock.shutdown().await;
        }
    });
    Ok((port, handle))
}

#[tokio::test]
async fn cdp_auto_clicks_download_pdf_and_captures_json_urls_on_real_chromium() -> anyhow::Result<()>
{
    if std::env::var_os("CI").is_some() || !std::path::Path::new("/usr/bin/chromium").is_file() {
        return Ok(());
    }
    let (port, server) = spawn_mock_invoice_server().await?;
    let url = format!("http://127.0.0.1:{port}/invoice");
    let outcome = fetch_invoice_with_cdp(&url)
        .await
        .ok_or_else(|| anyhow::anyhow!("CDP fetch returned None"))?;
    server.abort();

    assert!(!outcome.blocked_by_verification);
    let (bytes, ext) = outcome
        .saved_bytes
        .ok_or_else(|| anyhow::anyhow!("CDP did not capture downloaded PDF"))?;
    assert_eq!(ext, "pdf");
    assert!(bytes.starts_with(b"%PDF-1.4"));
    assert!(
        outcome
            .discovered_doc_urls
            .iter()
            .any(|u| u.contains("inv.jss.com.cn/signed/")),
        "CDP should also harvest pdfUrl from XHR JSON"
    );
    Ok(())
}
