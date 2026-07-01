#!/usr/bin/env node

const { execSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const INITIAL_COMMIT_MESSAGE = "Initial commit";

const colors = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  blue: "\x1b[34m",
};

function paint(color, text) {
  return `${colors[color]}${text}${colors.reset}`;
}

function logStep(message) {
  console.log(`${paint("cyan", "→")} ${message}`);
}

function logSuccess(message) {
  console.log(`${paint("green", "✓")} ${message}`);
}

function logWarn(message) {
  console.log(`${paint("yellow", "!")} ${message}`);
}

function logError(message) {
  console.error(`${paint("red", "✗")} ${message}`);
}

function commandExists(command) {
  const check = process.platform === "win32" ? `where ${command}` : `command -v ${command}`;
  const result = spawnSync(check, { shell: true, stdio: "ignore" });
  return result.status === 0;
}

function run(command, options = {}) {
  const { silent = false, allowFailure = false } = options;

  if (!silent) {
    logStep(command);
  }

  try {
    const output = execSync(command, {
      cwd: process.cwd(),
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
      };
    }
    throw error;
  }
}

function isGitRepository() {
  return fs.existsSync(path.join(process.cwd(), ".git"));
}

function hasGitRemote() {
  const result = run("git remote", { silent: true, allowFailure: true });
  return result.ok && result.output.trim().length > 0;
}

function hasStagedOrUnstagedChanges() {
  const result = run("git status --porcelain", { silent: true, allowFailure: true });
  return result.ok && result.output.trim().length > 0;
}

function hasCommits() {
  const result = run("git rev-parse --verify HEAD", { silent: true, allowFailure: true });
  return result.ok;
}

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

function ensureGitignore() {
  const gitignorePath = path.join(process.cwd(), ".gitignore");

  if (fs.existsSync(gitignorePath)) {
    logSuccess(".gitignore already exists — keeping your file");
    return;
  }

  fs.writeFileSync(gitignorePath, DEFAULT_GITIGNORE, "utf8");
  logSuccess("Created a standard .gitignore (Node.js, Python, .env, venv)");
}

function createReadlineInterface() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

function ask(rl, question, defaultValue = "") {
  const suffix = defaultValue ? ` ${paint("dim", `[${defaultValue}]`)}` : "";

  return new Promise((resolve) => {
    rl.question(`${question}${suffix}: `, (answer) => {
      const trimmed = answer.trim();
      resolve(trimmed || defaultValue);
    });
  });
}

async function askVisibility(rl) {
  while (true) {
    const answer = (await ask(rl, "Visibility (public/private)", "public")).toLowerCase();

    if (answer === "public" || answer === "private") {
      return answer;
    }

    logWarn('Please enter "public" or "private".');
  }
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
  console.log(paint("bold", "\nship-tool — publish a project to GitHub\n"));

  logStep("Checking prerequisites...");

  if (!commandExists("git")) {
    logError("git is not installed or not on your PATH.");
    console.log(`
Install Git:
  Windows:  https://git-scm.com/download/win
  macOS:    xcode-select --install   OR   brew install git
  Linux:    sudo apt install git     (Debian/Ubuntu)
`);
    process.exit(1);
  }

  if (!commandExists("gh")) {
    logError("GitHub CLI (gh) is not installed or not on your PATH.");
    console.log(`
Install GitHub CLI:
  Windows:  winget install GitHub.cli
            OR https://cli.github.com/
  macOS:    brew install gh
  Linux:    https://github.com/cli/cli/blob/trunk/docs/install_linux.md

After installing, run: gh auth login
`);
    process.exit(1);
  }

  const authCheck = run("gh auth status", { silent: true, allowFailure: true });
  if (!authCheck.ok) {
    logError("GitHub CLI is not authenticated.");
    console.log(`\nRun ${paint("bold", "gh auth login")} and try again.\n`);
    process.exit(1);
  }

  logSuccess("git and gh are installed and authenticated");
}

async function main() {
  checkPrerequisites();

  const cwd = process.cwd();
  const defaultRepoName = path.basename(cwd);
  const alreadyRepo = isGitRepository();

  if (alreadyRepo) {
    logSuccess("Already a git repository — skipping git init");
  } else {
    logStep("Not a git repository yet — will run git init");
  }

  if (alreadyRepo && hasGitRemote()) {
    logError("This directory already has a git remote configured.");
    console.log(
      `\nRemove the existing remote first if you want to publish elsewhere:\n  ${paint("dim", "git remote -v")}\n`
    );
    process.exit(1);
  }

  ensureGitignore();

  const rl = createReadlineInterface();

  let repoName;
  while (true) {
    repoName = await ask(rl, "Repository name", defaultRepoName);
    const validationError = validateRepoName(repoName);
    if (!validationError) {
      break;
    }
    logWarn(validationError);
  }

  const visibility = await askVisibility(rl);
  rl.close();

  console.log("");
  logStep(`Publishing ${paint("bold", repoName)} as a ${visibility} repository...\n`);

  try {
    if (!alreadyRepo) {
      run("git init");
      logSuccess("Initialized git repository");
    }

    run("git add .");
    logSuccess("Staged all files");

    const commitResult = run('git commit -m "Initial commit"', {
      allowFailure: true,
    });

    if (commitResult.ok) {
      logSuccess(`Created initial commit ("${INITIAL_COMMIT_MESSAGE}")`);
    } else if (hasCommits()) {
      if (hasStagedOrUnstagedChanges()) {
        run('git commit -m "Initial commit"');
        logSuccess("Created commit with staged changes");
      } else {
        logWarn("Nothing new to commit — continuing with existing history");
      }
    } else {
      logWarn("No files to commit yet — repository will still be created on GitHub");
    }

    const visibilityFlag = visibility === "private" ? "--private" : "--public";
    run(`gh repo create ${repoName} ${visibilityFlag} --source=. --remote=origin --push`);
    logSuccess(`Repository created and pushed to GitHub`);

    const repoUrlResult = run("gh repo view --json url -q .url", {
      silent: true,
      allowFailure: true,
    });

    console.log("");
    console.log(paint("green", paint("bold", "Done! Your project is on GitHub.")));
    if (repoUrlResult.ok && repoUrlResult.output.trim()) {
      console.log(`  ${repoUrlResult.output.trim()}`);
    }
    console.log("");
  } catch (error) {
    console.log("");
    logError("Publishing failed.");
    if (error.message) {
      console.error(paint("dim", error.message));
    }
    console.log(
      `\nCommon fixes:\n` +
        `  • Run ${paint("bold", "gh auth login")} if authentication expired\n` +
        `  • Pick a repository name that does not already exist on your account\n` +
        `  • Ensure you have network access\n`
    );
    process.exit(1);
  }
}

main().catch((error) => {
  logError(error.message || "Unexpected error");
  process.exit(1);
});
