const fs = require("fs");
const path = require("path");

const OLLAMA_URL = "http://localhost:11434/api/generate";
const OLLAMA_MODEL = "llama3";
const OLLAMA_TIMEOUT_MS = 120000;
const MAX_LISTED_FILES = 60;

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "venv",
  ".venv",
  "env",
  "__pycache__",
  "dist",
  "build",
  "out",
  ".next",
  "coverage",
  ".pytest_cache",
  ".cache",
]);

class OllamaNotRunningError extends Error {
  constructor() {
    super("Ollama is not running. Start it with: ollama serve");
    this.name = "OllamaNotRunningError";
  }
}

function hasReadme(projectDir) {
  return fs.existsSync(path.join(projectDir, "README.md"));
}

function listProjectFiles(projectDir) {
  const files = [];
  const extensions = new Set();

  function walk(currentDir) {
    if (files.length >= MAX_LISTED_FILES) {
      return;
    }

    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (files.length >= MAX_LISTED_FILES) {
        return;
      }

      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          walk(fullPath);
        }
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const relativePath = path.relative(path.resolve(projectDir), fullPath).replace(/\\/g, "/");
      files.push(relativePath);

      const ext = path.extname(entry.name).toLowerCase();
      if (ext) {
        extensions.add(ext);
      }
    }
  }

  walk(path.resolve(projectDir));

  const extensionSummary = [...extensions].sort().join(", ");
  if (extensionSummary) {
    files.push(`(extensions: ${extensionSummary})`);
  }

  return files.length > 0 ? files : ["(no files detected yet)"];
}

function buildOllamaPrompt(folderName, fileList) {
  return (
    `Write a short, professional README.md for a project in a folder named ${folderName}. ` +
    `Include a Title, short Description, and Tech Stack based on these files: ${fileList.join(", ")}. ` +
    "Only output the markdown code, no extra conversational text."
  );
}

function extractMarkdownContent(text) {
  const trimmed = text.trim();

  const fencedMatch = trimmed.match(/^```(?:markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }

  const inlineFence = trimmed.match(/```(?:markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```/i);
  if (inlineFence) {
    return inlineFence[1].trim();
  }

  return trimmed;
}

function isConnectionError(error) {
  if (!error) {
    return false;
  }

  const codes = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT"]);
  return codes.has(error.code) || error.name === "TimeoutError" || error.name === "AbortError";
}

async function requestOllama(prompt) {
  let response;

  try {
    response = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
      }),
      signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
    });
  } catch (error) {
    if (isConnectionError(error)) {
      throw new OllamaNotRunningError();
    }
    throw error;
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(
        `Ollama model "${OLLAMA_MODEL}" was not found. Pull it with: ollama pull ${OLLAMA_MODEL}`
      );
    }
    throw new Error(`Ollama request failed with status ${response.status}`);
  }

  const data = await response.json();
  const content = extractMarkdownContent(data.response ?? "");

  if (!content) {
    throw new Error("Ollama returned an empty README response.");
  }

  return content;
}

async function generateReadmeWithOllama(projectDir) {
  const resolvedDir = path.resolve(projectDir);
  const folderName = path.basename(resolvedDir);
  const fileList = listProjectFiles(resolvedDir);
  const prompt = buildOllamaPrompt(folderName, fileList);
  const content = await requestOllama(prompt);
  const readmePath = path.join(resolvedDir, "README.md");

  fs.writeFileSync(readmePath, `${content}\n`, "utf8");
  return readmePath;
}

module.exports = {
  OllamaNotRunningError,
  buildOllamaPrompt,
  extractMarkdownContent,
  generateReadmeWithOllama,
  hasReadme,
  listProjectFiles,
};
