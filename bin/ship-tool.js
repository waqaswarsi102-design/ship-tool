#!/usr/bin/env node

const readline = require("readline");
const path = require("path");
const {
  checkPrerequisites,
  createLogger,
  publishProject,
  suggestRepoName,
  validateRepoName,
} = require("../lib/ship-core");
const { generateReadmeWithOllama, hasReadme, OllamaNotRunningError } = require("../lib/readme");

const colors = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};

function paint(color, text) {
  return `${colors[color]}${text}${colors.reset}`;
}

function createCliLogger() {
  return createLogger({
    onStep: (message) => console.log(`${paint("cyan", "→")} ${message}`),
    onSuccess: (message) => console.log(`${paint("green", "✓")} ${message}`),
    onWarn: (message) => console.log(`${paint("yellow", "!")} ${message}`),
    onError: (message) => console.error(`${paint("red", "✗")} ${message}`),
  });
}

function logError(message) {
  console.error(`${paint("red", "✗")} ${message}`);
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
  const logger = createCliLogger();

  while (true) {
    const answer = (await ask(rl, "Visibility (public/private)", "public")).toLowerCase();

    if (answer === "public" || answer === "private") {
      return answer;
    }

    logger.onWarn('Please enter "public" or "private".');
  }
}

async function askYesNo(rl, question, defaultYes = false) {
  const logger = createCliLogger();
  const defaultLabel = defaultYes ? "y" : "n";

  while (true) {
    const answer = (await ask(rl, question, defaultLabel)).toLowerCase();

    if (answer === "y" || answer === "yes") {
      return true;
    }
    if (answer === "n" || answer === "no") {
      return false;
    }
    if (answer === "" && defaultYes) {
      return true;
    }
    if (answer === "" && !defaultYes) {
      return false;
    }

    logger.onWarn('Please enter "y" or "n".');
  }
}

async function maybeCreateReadme(projectDir, rl, logger) {
  if (hasReadme(projectDir)) {
    logger.onSuccess("README.md already exists — keeping your file");
    return;
  }

  const shouldCreate = await askYesNo(
    rl,
    "No README.md found. Generate one with local AI (Ollama)? (y/n)"
  );

  if (!shouldCreate) {
    logger.onWarn("Skipping README.md generation");
    return;
  }

  logger.onStep("Generating README.md with Ollama (llama3)...");

  try {
    const readmePath = await generateReadmeWithOllama(projectDir);
    logger.onSuccess(`Created README.md at ${readmePath}`);
  } catch (error) {
    if (error instanceof OllamaNotRunningError || error.name === "OllamaNotRunningError") {
      logError("Ollama is not running. Start it with: ollama serve");
    } else {
      logError(error.message || "Failed to generate README.md with Ollama");
    }
    logger.onWarn("Continuing without README.md");
  }
}

function printPrerequisiteFailure(result) {
  console.log(paint("bold", "\nship-tool — publish a project to GitHub\n"));
  console.log(`${paint("cyan", "→")} Checking prerequisites...`);
  logError(result.error);
  if (result.hints?.length) {
    console.log(`\n${result.hints.join("\n")}\n`);
  }
}

async function main() {
  const prereq = checkPrerequisites();
  if (!prereq.ok) {
    printPrerequisiteFailure(prereq);
    process.exit(1);
  }

  const logger = createCliLogger();
  console.log(paint("bold", "\nship-tool — publish a project to GitHub\n"));
  console.log(`${paint("cyan", "→")} Checking prerequisites...`);
  logger.onSuccess("git and gh are installed and authenticated");

  const cwd = process.cwd();
  const defaultRepoName = suggestRepoName(cwd);
  const rl = createReadlineInterface();

  await maybeCreateReadme(cwd, rl, logger);

  let repoName;
  while (true) {
    repoName = await ask(rl, "Repository name", defaultRepoName);
    const validationError = validateRepoName(repoName);
    if (!validationError) {
      break;
    }
    logger.onWarn(validationError);
  }

  const visibility = await askVisibility(rl);

  console.log("");
  logger.onStep(`Publishing ${paint("bold", repoName)} as a ${visibility} repository...\n`);

  try {
    const result = await publishProject({
      projectDir: cwd,
      repoName,
      visibility,
      logger,
      confirm: (message, defaultYes) => askYesNo(rl, message, defaultYes),
    });

    console.log("");
    console.log(paint("green", paint("bold", "Done! Your project is on GitHub.")));
    if (result.repoUrl) {
      console.log(`  ${result.repoUrl}`);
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
    rl.close();
    process.exit(1);
  }

  rl.close();
}

main().catch((error) => {
  logError(error.message || "Unexpected error");
  process.exit(1);
});
