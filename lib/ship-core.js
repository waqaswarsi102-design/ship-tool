const { execSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const INITIAL_COMMIT_MESSAGE = "Initial commit";

const DEFAULT_GITIGNORE = `# Dependencies
node_modules/

# Python
__pycache__/
*.py[cod]
*$py.class
*.so
.Python
venv/
.venv/
env/
ENV/

# Environment variables
.env
.env.*
!.env.example

# Build output
dist/
build/
out/
*.egg-info/

# Logs
logs/
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*

# OS files
.DS_Store
Thumbs.db
desktop.ini

# IDE / editor
.idea/
.vscode/
*.swp
*.swo
*~

# Test / coverage
coverage/
.coverage
htmlcov/
.pytest_cache/
.nyc_output/

# Misc
*.local
.cache/
`;

function noop() {}

function createLogger(callbacks = {}) {
  const onStep = callbacks.onStep ?? noop;
  const onSuccess = callbacks.onSuccess ?? noop;
  const onWarn = callbacks.onWarn ?? noop;
  const onError = callbacks.onError ?? noop;

  return { onStep, onSuccess, onWarn, onError };
}

function commandExists(command) {
  const check = process.platform === "win32" ? `where ${command}` : `command -v ${command}`;
  const result = spawnSync(check, { shell: true, stdio: "ignore" });
  return result.status === 0;
}

function run(command, projectDir, options = {}) {
  const { silent = false, allowFailure = false, onStep = noop } = options;

  if (!silent) {
    onStep(command);
  }

  try {
    const output = execSync(command, {
      cwd: projectDir,
      encoding: "utf8",
      stdio: silent ? "pipe" : "inherit",
      shell: true,
    });
    return { ok: true, output: output ?? "" };
  } catch (error) {
    if (allowFailure) {
      return {
        ok: false,
        output: error.stdout?.toString() ?? "",
        stderr: error.stderr?.toString() ?? "",
        code: error.status,
        message: error.message,
      };
    }
    throw error;
  }
}

function isGitRepository(projectDir) {
  return fs.existsSync(path.join(projectDir, ".git"));
}

function hasGitRemote(projectDir) {
  const result = run("git remote", projectDir, { silent: true, allowFailure: true });
  return result.ok && result.output.trim().length > 0;
}

function listGitRemotes(projectDir) {
  const result = run("git remote -v", projectDir, { silent: true, allowFailure: true });
  if (!result.ok) {
    return [];
  }

  const seen = new Map();
  for (const line of result.output.split(/\r?\n/)) {
    const match = line.trim().match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/);
    if (!match) {
      continue;
    }

    const [, name, url, type] = match;
    if (!seen.has(name)) {
      seen.set(name, { name, fetchUrl: "", pushUrl: "" });
    }

    const remote = seen.get(name);
    if (type === "fetch") {
      remote.fetchUrl = url;
    } else {
      remote.pushUrl = url;
    }
  }

  return [...seen.values()];
}

function parseGithubRepo(url) {
  if (!url) {
    return null;
  }

  const sshMatch = url.match(/git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?/i);
  if (sshMatch) {
    return `${sshMatch[1]}/${sshMatch[2]}`;
  }

  const httpsMatch = url.match(/github\.com[/:]([^/]+)\/([^/.]+)(?:\.git)?/i);
  if (httpsMatch) {
    return `${httpsMatch[1]}/${httpsMatch[2]}`;
  }

  return null;
}

function githubRepoExists(repoSlug, projectDir) {
  const result = run(`gh repo view ${repoSlug}`, projectDir, {
    silent: true,
    allowFailure: true,
  });
  return result.ok;
}

function removeGitRemote(projectDir, remoteName, logger) {
  run(`git remote remove ${remoteName}`, projectDir, { onStep: logger.onStep });
  logger.onSuccess(`Removed stale remote "${remoteName}"`);
}

async function resolveExistingRemotes({
  projectDir,
  repoName,
  logger,
  confirm,
  autoFixStaleRemote = false,
}) {
  const remotes = listGitRemotes(projectDir);
  if (remotes.length === 0) {
    return { mode: "create" };
  }

  const origin = remotes.find((remote) => remote.name === "origin") ?? remotes[0];
  const remoteUrl = origin.pushUrl || origin.fetchUrl;
  const remoteSlug = parseGithubRepo(remoteUrl);

  logger.onWarn(`Found existing git remote "${origin.name}" → ${remoteUrl}`);

  if (!remoteSlug) {
    const shouldReplace = confirm
      ? await confirm(
          `Remote "${origin.name}" is not a GitHub URL. Remove it and continue? (y/n)`,
          false
        )
      : false;

    if (!shouldReplace) {
      throw new Error("Publishing cancelled. Remove the existing remote manually with: git remote remove origin");
    }

    for (const remote of remotes) {
      removeGitRemote(projectDir, remote.name, logger);
    }
    return { mode: "create" };
  }

  const remoteRepoName = remoteSlug.split("/")[1];
  const remoteExists = githubRepoExists(remoteSlug, projectDir);

  if (remoteExists) {
    if (remoteRepoName === repoName) {
      logger.onSuccess(`GitHub repo already exists (${remoteSlug}) — will push to it`);
      return { mode: "push-existing", remoteName: origin.name, repoSlug: remoteSlug };
    }

    const shouldReplace = confirm
      ? await confirm(
          `Remote points to "${remoteSlug}" but you chose "${repoName}". Replace remote? (y/n)`,
          false
        )
      : false;

    if (!shouldReplace) {
      throw new Error(
        `Publishing cancelled. Existing remote points to ${remoteSlug}. Remove it with: git remote remove origin`
      );
    }

    for (const remote of remotes) {
      removeGitRemote(projectDir, remote.name, logger);
    }
    return { mode: "create" };
  }

  logger.onWarn(`GitHub repo "${remoteSlug}" does not exist — remote looks stale`);

  const shouldReplace = confirm
    ? await confirm("Remove stale remote and create a new GitHub repo? (y/n)", true)
    : autoFixStaleRemote;

  if (!shouldReplace) {
    throw new Error(
      `Publishing cancelled. Remove the stale remote with: git remote remove ${origin.name}`
    );
  }

  for (const remote of remotes) {
    removeGitRemote(projectDir, remote.name, logger);
  }

  return { mode: "create" };
}

function getDefaultBranch(projectDir) {
  const result = run("git branch --show-current", projectDir, {
    silent: true,
    allowFailure: true,
  });

  const branch = result.ok ? result.output.trim() : "";
  return branch || "master";
}

function hasStagedOrUnstagedChanges(projectDir) {
  const result = run("git status --porcelain", projectDir, { silent: true, allowFailure: true });
  return result.ok && result.output.trim().length > 0;
}

function hasCommits(projectDir) {
  const result = run("git rev-parse --verify HEAD", projectDir, { silent: true, allowFailure: true });
  return result.ok;
}

function suggestRepoName(projectDir) {
  const raw = path.basename(path.resolve(projectDir));
  const sanitized = raw
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/^-+|-+$/g, "");

  return sanitized || "my-project";
}

function validateRepoName(name) {
  if (!name) {
    return "Repository name cannot be empty.";
  }

  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    return "Use only letters, numbers, dots, hyphens, and underscores.";
  }

  if (name.length > 100) {
    return "Repository name must be 100 characters or fewer.";
  }

  return null;
}

function checkPrerequisites() {
  if (!commandExists("git")) {
    return {
      ok: false,
      error: "git is not installed or not on your PATH.",
      hints: [
        "Windows: https://git-scm.com/download/win",
        "macOS: xcode-select --install OR brew install git",
        "Linux: sudo apt install git",
      ],
    };
  }

  if (!commandExists("gh")) {
    return {
      ok: false,
      error: "GitHub CLI (gh) is not installed or not on your PATH.",
      hints: [
        "Windows: winget install GitHub.cli",
        "macOS: brew install gh",
        "Linux: https://github.com/cli/cli/blob/trunk/docs/install_linux.md",
        "After installing, run: gh auth login",
      ],
    };
  }

  const authCheck = run("gh auth status", process.cwd(), { silent: true, allowFailure: true });
  if (!authCheck.ok) {
    return {
      ok: false,
      error: "GitHub CLI is not authenticated.",
      hints: ["Run: gh auth login"],
    };
  }

  return { ok: true };
}

function ensureGitignore(projectDir, logger) {
  const gitignorePath = path.join(projectDir, ".gitignore");

  if (fs.existsSync(gitignorePath)) {
    logger.onSuccess(".gitignore already exists — keeping your file");
    return;
  }

  fs.writeFileSync(gitignorePath, DEFAULT_GITIGNORE, "utf8");
  logger.onSuccess("Created a standard .gitignore (Node.js, Python, .env, venv)");
}

async function publishProject({
  projectDir,
  repoName,
  visibility,
  logger = createLogger(),
  confirm,
  autoFixStaleRemote = false,
}) {
  const resolvedDir = path.resolve(projectDir);

  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    throw new Error(`Project folder does not exist: ${resolvedDir}`);
  }

  const nameError = validateRepoName(repoName);
  if (nameError) {
    throw new Error(nameError);
  }

  if (visibility !== "public" && visibility !== "private") {
    throw new Error('Visibility must be "public" or "private".');
  }

  const alreadyRepo = isGitRepository(resolvedDir);

  if (alreadyRepo) {
    logger.onSuccess("Already a git repository — skipping git init");
  } else {
    logger.onStep("Not a git repository yet — will run git init");
  }

  const runInProject = (command, options = {}) =>
    run(command, resolvedDir, { ...options, onStep: logger.onStep });

  let publishMode = { mode: "create" };

  if (alreadyRepo && hasGitRemote(resolvedDir)) {
    publishMode = await resolveExistingRemotes({
      projectDir: resolvedDir,
      repoName,
      logger,
      confirm,
      autoFixStaleRemote,
    });
  }

  ensureGitignore(resolvedDir, logger);

  if (!alreadyRepo) {
    runInProject("git init");
    logger.onSuccess("Initialized git repository");
  }

  runInProject("git add .");
  logger.onSuccess("Staged all files");

  const commitResult = runInProject('git commit -m "Initial commit"', { allowFailure: true });

  if (commitResult.ok) {
    logger.onSuccess(`Created initial commit ("${INITIAL_COMMIT_MESSAGE}")`);
  } else if (hasCommits(resolvedDir)) {
    if (hasStagedOrUnstagedChanges(resolvedDir)) {
      runInProject('git commit -m "Initial commit"');
      logger.onSuccess("Created commit with staged changes");
    } else {
      logger.onWarn("Nothing new to commit — continuing with existing history");
    }
  } else {
    logger.onWarn("No files to commit yet — repository will still be created on GitHub");
  }

  if (publishMode.mode === "push-existing") {
    const branch = getDefaultBranch(resolvedDir);
    runInProject(`git push -u ${publishMode.remoteName} ${branch}`);
    logger.onSuccess("Pushed to existing GitHub repository");
  } else {
    const visibilityFlag = visibility === "private" ? "--private" : "--public";
    runInProject(`gh repo create ${repoName} ${visibilityFlag} --source=. --remote=origin --push`);
    logger.onSuccess("Repository created and pushed to GitHub");
  }

  const repoUrlResult = runInProject("gh repo view --json url -q .url", {
    silent: true,
    allowFailure: true,
  });

  const repoUrl = repoUrlResult.ok ? repoUrlResult.output.trim() : "";
  return { repoUrl, projectDir: resolvedDir, repoName, visibility };
}

function pickFolderWindows() {
  if (process.platform !== "win32") {
    return null;
  }

  const script = [
    "Add-Type -AssemblyName System.Windows.Forms",
    "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
    "$dialog.Description = 'Select project folder to publish'",
    "$dialog.ShowNewFolderButton = $true",
    "if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {",
    "  Write-Output $dialog.SelectedPath",
    "}",
  ].join("; ");

  const result = spawnSync(
    "powershell",
    ["-NoProfile", "-STA", "-Command", script],
    { encoding: "utf8", shell: false }
  );

  const selected = result.stdout?.trim();
  return selected || null;
}

module.exports = {
  INITIAL_COMMIT_MESSAGE,
  checkPrerequisites,
  commandExists,
  createLogger,
  githubRepoExists,
  listGitRemotes,
  parseGithubRepo,
  pickFolderWindows,
  publishProject,
  suggestRepoName,
  validateRepoName,
};
