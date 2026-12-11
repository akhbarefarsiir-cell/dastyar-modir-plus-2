export function renderIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>دستیار مدیر پلاس — Dastyar Platform API</title>
  <meta name="description" content="Multi-tenant Telegram channel management and domestic messenger relay platform API migrated from Python/FastAPI to Node.js/Express." />
  <meta property="og:title" content="دستیار مدیر پلاس — Dastyar Platform API" />
  <meta property="og:description" content="Multi-tenant Telegram channel management and domestic messenger relay platform API migrated from Python/FastAPI to Node.js/Express." />
  <style>
    :root {
      color-scheme: light;
      --bg: #f8fafc;
      --surface: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --accent: #0284c7;
      --code-bg: #f1f5f9;
      --ok: #15803d;
      --stub: #b45309;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 2rem 1rem;
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
    }
    main {
      max-width: 820px;
      margin: 0 auto;
    }
    header {
      margin-bottom: 1.5rem;
    }
    h1 {
      margin: 0 0 0.35rem;
      font-size: 1.6rem;
    }
    p.lead {
      margin: 0;
      color: var(--muted);
      font-size: 0.96rem;
    }
    section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 1.25rem;
      margin-bottom: 1rem;
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: 1.05rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      direction: ltr;
      text-align: left;
      font-size: 0.9rem;
    }
    th, td {
      padding: 0.55rem 0.6rem;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    th {
      color: var(--muted);
      font-weight: 600;
      font-size: 0.8rem;
      text-transform: uppercase;
    }
    tr:last-child td { border-bottom: none; }
    code {
      background: var(--code-bg);
      padding: 0.12rem 0.4rem;
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.85em;
    }
    .ok { color: var(--ok); font-weight: 600; }
    .stub { color: var(--stub); font-weight: 600; }
    .actions {
      display: flex;
      gap: 0.6rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
      direction: ltr;
    }
    button {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      padding: 0.4rem 0.75rem;
      border-radius: 6px;
      cursor: pointer;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.84rem;
    }
    button:hover {
      border-color: var(--accent);
      color: var(--accent);
    }
    pre {
      margin: 0;
      padding: 0.8rem;
      background: var(--code-bg);
      border-radius: 6px;
      overflow-x: auto;
      direction: ltr;
      text-align: left;
      font-size: 0.84rem;
    }
    .note {
      font-size: 0.88rem;
      color: var(--muted);
      margin: 0;
    }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>دستیار مدیر پلاس — Dastyar Platform API</h1>
      <p class="lead">
        نسخهٔ مهاجرت‌یافتهٔ سرویس API پلتفرم چندمستأجری مدیریت کانال‌های تلگرام و پیام‌رسان‌های داخلی (از Python/FastAPI به Node.js/Express).
      </p>
    </header>

    <section>
      <h2>تست سریع سرویس</h2>
      <div class="actions">
        <button type="button" data-endpoint="/health">GET /health</button>
        <button type="button" data-endpoint="/worker/health">GET /worker/health</button>
      </div>
      <pre id="output">برای مشاهدهٔ خروجی JSON، روی یکی از مسیرها کلیک کنید.</pre>
    </section>

    <section>
      <h2>مسیرهای API</h2>
      <table>
        <thead>
          <tr>
            <th>Method</th>
            <th>Path</th>
            <th>Auth</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><code>GET</code></td>
            <td><code>/health</code></td>
            <td>Public</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>GET</code></td>
            <td><code>/worker/health</code></td>
            <td>Internal</td>
            <td class="ok">Migrated (in-memory mock)</td>
          </tr>
          <tr>
            <td><code>GET</code></td>
            <td><code>/platform/dashboard</code></td>
            <td>Bearer JWT (platform)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>GET</code></td>
            <td><code>/platform/users</code></td>
            <td>Bearer JWT (platform)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>POST</code></td>
            <td><code>/platform/users/:user_id/status</code></td>
            <td>Bearer JWT (platform)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>GET</code></td>
            <td><code>/platform/workspaces/:workspace_id</code></td>
            <td>Bearer JWT (platform)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>GET</code></td>
            <td><code>/workspace/channels</code></td>
            <td>Bearer JWT (workspace)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>POST</code></td>
            <td><code>/workspace/channels</code></td>
            <td>Bearer JWT (workspace)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>GET</code></td>
            <td><code>/workspace/publishing-jobs</code></td>
            <td>Bearer JWT (workspace)</td>
            <td class="ok">Migrated</td>
          </tr>
          <tr>
            <td><code>POST</code></td>
            <td><code>/bot/webhook</code></td>
            <td>Secret header</td>
            <td class="stub">501 Stub</td>
          </tr>
          <tr>
            <td><code>POST</code></td>
            <td><code>/payments/abangateway/callback</code></td>
            <td>Gateway callback</td>
            <td class="stub">501 Stub</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section>
      <h2>یادداشت اجرا در این محیط</h2>
      <p class="note">
        ذخیره‌سازی دیتابیس (PostgreSQL) و صف/کش (Redis / arq) با حافظهٔ موقت (in-memory) شبیه‌سازی شده‌اند.
        فرآیندهای مستقل پایتونی شامل ربات تلگرام (aiogram)، Worker صف، ربات بکاپ محرمانه، و رله‌های پیام‌رسان‌های داخلی (روبیکا، بله، ایتا، سروش پلاس، آیگپ) در این نسخهٔ Node.js غیرفعال هستند.
      </p>
    </section>
  </main>

  <script>
    const output = document.getElementById("output");
    async function probe(endpoint) {
      output.textContent = "Loading " + endpoint + " ...";
      try {
        const res = await fetch(endpoint);
        const data = await res.json();
        output.textContent = res.status + " " + endpoint + "\\n" + JSON.stringify(data, null, 2);
      } catch (err) {
        output.textContent = "Request failed: " + err.message;
      }
    }
    document.querySelectorAll("button[data-endpoint]").forEach((btn) => {
      btn.addEventListener("click", () => probe(btn.getAttribute("data-endpoint")));
    });
    probe("/health");
  </script>
</body>
</html>`;
}
