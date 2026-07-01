#!/usr/bin/env node

const http = require("http");
const { exec } = require("child_process");
const path = require("path");
const {
  checkPrerequisites,
  createLogger,
  pickFolderWindows,
  publishProject,
  suggestRepoName,
  validateRepoName,
} = require("../lib/ship-core");

const PORT = Number(process.env.SHIP_TOOL_PORT) || 3847;
const initialProjectDir = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();

function openBrowser(url) {
  const command =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;

  exec(command);
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function getHtml(initialDir) {
  const safeDir = JSON.stringify(initialDir);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ship-tool</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #0f1117;
      --panel: #171b24;
      --border: #2a3142;
      --text: #e8ecf4;
      --muted: #9aa6bd;
      --accent: #4f8cff;
      --accent-hover: #3d78eb;
      --success: #3ecf8e;
      --error: #ff6b6b;
      --warn: #f5c451;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, sans-serif;
      background: linear-gradient(180deg, #0b0d12, var(--bg));
      color: var(--text);
      min-height: 100vh;
      padding: 32px 16px;
    }
    .wrap { max-width: 720px; margin: 0 auto; }
    h1 { margin: 0 0 8px; font-size: 1.8rem; }
    .subtitle { color: var(--muted); margin-bottom: 24px; }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
    }
    label {
      display: block;
      font-size: 0.9rem;
      color: var(--muted);
      margin-bottom: 8px;
    }
    .field { margin-bottom: 18px; }
    input[type="text"] {
      width: 100%;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #0f131b;
      color: var(--text);
      font-size: 0.95rem;
    }
    .row { display: flex; gap: 10px; }
    .row input { flex: 1; }
    button {
      border: none;
      border-radius: 10px;
      padding: 12px 16px;
      font-size: 0.95rem;
      cursor: pointer;
      transition: 0.15s ease;
    }
    .btn-secondary {
      background: #222938;
      color: var(--text);
      border: 1px solid var(--border);
    }
    .btn-secondary:hover { background: #2a3345; }
    .btn-primary {
      width: 100%;
      background: var(--accent);
      color: white;
      font-weight: 600;
      margin-top: 8px;
    }
    .btn-primary:hover { background: var(--accent-hover); }
    .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
    .visibility {
      display: flex;
      gap: 12px;
    }
    .pill {
      flex: 1;
      text-align: center;
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      cursor: pointer;
      user-select: none;
    }
    .pill.active {
      border-color: var(--accent);
      background: rgba(79, 140, 255, 0.12);
      color: var(--accent);
      font-weight: 600;
    }
    .status {
      margin-top: 18px;
      padding: 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #0f131b;
      min-height: 180px;
      white-space: pre-wrap;
      font-family: Consolas, "Cascadia Mono", monospace;
      font-size: 0.85rem;
      line-height: 1.5;
      overflow: auto;
    }
    .line-step { color: #7ec8ff; }
    .line-ok { color: var(--success); }
    .line-warn { color: var(--warn); }
    .line-err { color: var(--error); }
    .footer { margin-top: 14px; color: var(--muted); font-size: 0.85rem; }
    a { color: var(--accent); }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>ship-tool</h1>
    <p class="subtitle">Publish a local project to GitHub</p>

    <div class="card">
      <div class="field">
        <label for="projectDir">Project folder</label>
        <div class="row">
          <input id="projectDir" type="text" />
          <button type="button" class="btn-secondary" id="browseBtn">Browse</button>
        </div>
      </div>

      <div class="field">
        <label for="repoName">Repository name</label>
        <input id="repoName" type="text" />
      </div>

      <div class="field">
        <label>Visibility</label>
        <div class="visibility">
          <div class="pill active" data-visibility="public">Public</div>
          <div class="pill" data-visibility="private">Private</div>
        </div>
      </div>

      <button class="btn-primary" id="publishBtn">Publish to GitHub</button>

      <div class="status" id="status">Checking prerequisites...</div>
      <div class="footer">CLI still available: <code>ship-tool</code></div>
    </div>
  </div>

  <script>
    const projectDirInput = document.getElementById("projectDir");
    const repoNameInput = document.getElementById("repoName");
    const statusEl = document.getElementById("status");
    const publishBtn = document.getElementById("publishBtn");
    const browseBtn = document.getElementById("browseBtn");
    const pills = [...document.querySelectorAll(".pill")];
    let visibility = "public";
    let repoUrl = "";

    projectDirInput.value = ${safeDir};
    repoNameInput.value = suggestLocal(projectDirInput.value);

    projectDirInput.addEventListener("input", () => {
      repoNameInput.value = suggestLocal(projectDirInput.value);
    });

    pills.forEach((pill) => {
      pill.addEventListener("click", () => {
        visibility = pill.dataset.visibility;
        pills.forEach((p) => p.classList.toggle("active", p === pill));
      });
    });

    browseBtn.addEventListener("click", async () => {
      appendStatus("Opening folder picker...", "step");
      const response = await fetch("/api/browse");
      const data = await response.json();
      if (data.path) {
        projectDirInput.value = data.path;
        repoNameInput.value = suggestLocal(data.path);
        appendStatus("Folder selected: " + data.path, "ok");
      } else {
        appendStatus("Folder picker cancelled.", "warn");
      }
    });

    publishBtn.addEventListener("click", publish);

    function suggestLocal(dir) {
      const base = dir.replace(/\\\\/g, "/").split("/").filter(Boolean).pop() || "my-project";
      return base.toLowerCase().replace(/\\s+/g, "-").replace(/[^a-z0-9._-]/g, "").replace(/^-+|-+$/g, "") || "my-project";
    }

    function appendStatus(message, type = "step") {
      const prefix = type === "ok" ? "✓ " : type === "warn" ? "! " : type === "err" ? "✗ " : "→ ";
      const line = document.createElement("div");
      line.className = "line-" + type;
      line.textContent = prefix + message;
      statusEl.appendChild(line);
      statusEl.scrollTop = statusEl.scrollHeight;
    }

    function clearStatus() {
      statusEl.textContent = "";
    }

    async function checkPrereq() {
      const response = await fetch("/api/check");
      const data = await response.json();
      clearStatus();
      if (!data.ok) {
        appendStatus(data.error, "err");
        (data.hints || []).forEach((hint) => appendStatus(hint, "warn"));
        publishBtn.disabled = true;
        return;
      }
      appendStatus("git and gh are installed and authenticated", "ok");
    }

    async function publish() {
      publishBtn.disabled = true;
      clearStatus();
      appendStatus("Publishing...", "step");

      try {
        const response = await fetch("/api/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectDir: projectDirInput.value.trim(),
            repoName: repoNameInput.value.trim(),
            visibility,
          }),
        });

        const data = await response.json();
        clearStatus();

        (data.logs || []).forEach((entry) => appendStatus(entry.message, entry.type));

        if (!response.ok) {
          appendStatus(data.error || "Publishing failed.", "err");
          return;
        }

        repoUrl = data.repoUrl || "";
        appendStatus("Done! Your project is on GitHub.", "ok");
        if (repoUrl) {
          const link = document.createElement("div");
          link.innerHTML = 'Open: <a href="' + repoUrl + '" target="_blank" rel="noreferrer">' + repoUrl + "</a>";
          statusEl.appendChild(link);
        }
      } catch (error) {
        clearStatus();
        appendStatus(error.message || "Unexpected error", "err");
      } finally {
        publishBtn.disabled = false;
      }
    }

    checkPrereq();
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(getHtml(initialProjectDir));
      return;
    }

    if (req.method === "GET" && req.url === "/api/check") {
      sendJson(res, 200, checkPrerequisites());
      return;
    }

    if (req.method === "GET" && req.url === "/api/browse") {
      const selected = pickFolderWindows();
      sendJson(res, 200, { path: selected });
      return;
    }

    if (req.method === "POST" && req.url === "/api/publish") {
      const body = await readBody(req);
      const projectDir = body.projectDir?.trim();
      const repoName = body.repoName?.trim();
      const visibility = body.visibility;

      const validationError = validateRepoName(repoName || "");
      if (!projectDir) {
        sendJson(res, 400, { error: "Project folder is required." });
        return;
      }
      if (validationError) {
        sendJson(res, 400, { error: validationError });
        return;
      }

      const logs = [];
      const logger = createLogger({
        onStep: (message) => logs.push({ type: "step", message }),
        onSuccess: (message) => logs.push({ type: "ok", message }),
        onWarn: (message) => logs.push({ type: "warn", message }),
        onError: (message) => logs.push({ type: "err", message }),
      });

      const prereq = checkPrerequisites();
      if (!prereq.ok) {
        sendJson(res, 400, { error: prereq.error, hints: prereq.hints, logs });
        return;
      }

      try {
        const result = await publishProject({
          projectDir,
          repoName,
          visibility,
          logger,
          autoFixStaleRemote: body.autoFixStaleRemote !== false,
        });
        sendJson(res, 200, { ok: true, repoUrl: result.repoUrl, logs });
      } catch (error) {
        sendJson(res, 500, { error: error.message || "Publishing failed.", logs });
      }
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Server error" });
  }
});

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`ship-tool GUI running at ${url}`);
  openBrowser(url);
});
