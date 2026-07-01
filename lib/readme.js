const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { commandExists } = require("./ship-core");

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

const STACK_DETECTORS = [
  {
    id: "nodejs",
    label: "Node.js",
    extensions: new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"]),
    markers: ["package.json"],
  },
  {
    id: "python",
    label: "Python",
    extensions: new Set([".py"]),
    markers: ["requirements.txt", "pyproject.toml", "Pipfile", "setup.py"],
  },
  {
    id: "htmlcss",
    label: "HTML/CSS",
    extensions: new Set([".html", ".htm", ".css"]),
    markers: ["index.html"],
  },
  {
    id: "java",
    label: "Java",
    extensions: new Set([".java"]),
    markers: ["pom.xml", "build.gradle", "build.gradle.kts"],
  },
  {
    id: "csharp",
    label: "C# / .NET",
    extensions: new Set([".cs"]),
    markers: [".csproj", ".sln"],
  },
  {
    id: "go",
    label: "Go",
    extensions: new Set([".go"]),
    markers: ["go.mod"],
  },
  {
    id: "rust",
    label: "Rust",
    extensions: new Set([".rs"]),
    markers: ["Cargo.toml"],
  },
];

function hasReadme(projectDir) {
  return fs.existsSync(path.join(projectDir, "README.md"));
}

function scanProject(projectDir) {
  const extensions = new Set();
  const markerFiles = new Set();
  let scanned = 0;
  const maxFiles = 1000;

  function walk(currentDir) {
    if (scanned >= maxFiles) {
      return;
    }

    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scanned >= maxFiles) {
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

      scanned += 1;
      const ext = path.extname(entry.name).toLowerCase();
      if (ext) {
        extensions.add(ext);
      }
      markerFiles.add(entry.name.toLowerCase());
    }
  }

  walk(path.resolve(projectDir));

  const stacks = STACK_DETECTORS.filter((stack) => {
    const hasExtension = [...stack.extensions].some((ext) => extensions.has(ext));
    const hasMarker = stack.markers.some((marker) => markerFiles.has(marker.toLowerCase()));
    return hasExtension || hasMarker;
  });

  return { extensions, markerFiles, stacks };
}

function fileExists(projectDir, filename) {
  return fs.existsSync(path.join(projectDir, filename));
}

function pickPythonEntry(projectDir) {
  for (const candidate of ["main.py", "app.py", "run.py", "manage.py"]) {
    if (fileExists(projectDir, candidate)) {
      return candidate;
    }
  }
  return "main.py";
}

function pickNodeEntry(projectDir) {
  const packageJsonPath = path.join(projectDir, "package.json");
  if (fs.existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
      if (pkg.scripts?.start) {
        return "npm start";
      }
      if (pkg.scripts?.dev) {
        return "npm run dev";
      }
      if (pkg.main) {
        return `node ${pkg.main}`;
      }
    } catch {
      // fall through to defaults
    }
  }

  for (const candidate of ["index.js", "app.js", "server.js", "main.js"]) {
    if (fileExists(projectDir, candidate)) {
      return `node ${candidate}`;
    }
  }

  return "node index.js";
}

function buildRunSteps(projectDir, stacks) {
  const steps = [];
  const stackIds = new Set(stacks.map((stack) => stack.id));

  if (stackIds.has("nodejs")) {
    steps.push("Install dependencies with `npm install`");
    steps.push(`Start the app with \`${pickNodeEntry(projectDir)}\``);
  }

  if (stackIds.has("python")) {
    if (fileExists(projectDir, "requirements.txt")) {
      steps.push("Install dependencies with `pip install -r requirements.txt`");
    } else if (fileExists(projectDir, "pyproject.toml")) {
      steps.push("Install dependencies with `pip install .`");
    } else {
      steps.push("Create a virtual environment and install dependencies");
    }
    steps.push(`Run the project with \`python ${pickPythonEntry(projectDir)}\``);
  }

  if (stackIds.has("htmlcss")) {
    const htmlFile = fileExists(projectDir, "index.html") ? "index.html" : "your HTML file";
    steps.push(`Open \`${htmlFile}\` in your browser`);
  }

  if (stackIds.has("java")) {
    steps.push("Build the project with Maven or Gradle");
    steps.push("Run the generated JAR or use your IDE run configuration");
  }

  if (stackIds.has("csharp")) {
    steps.push("Restore packages with `dotnet restore`");
    steps.push("Run the project with `dotnet run`");
  }

  if (stackIds.has("go")) {
    steps.push("Download dependencies with `go mod download`");
    steps.push("Run the project with `go run .`");
  }

  if (stackIds.has("rust")) {
    steps.push("Build the project with `cargo build`");
    steps.push("Run the project with `cargo run`");
  }

  if (steps.length === 0) {
    steps.push("Add your setup and start commands here");
  }

  return steps;
}

function generateReadmeContent(projectDir) {
  const resolvedDir = path.resolve(projectDir);
  const title = path.basename(resolvedDir);
  const { stacks } = scanProject(resolvedDir);
  const runSteps = buildRunSteps(resolvedDir, stacks);

  const techStackLines =
    stacks.length > 0
      ? stacks.map((stack) => `- ${stack.label}`).join("\n")
      : "- Add your primary languages and frameworks here";

  const runSection = runSteps.map((step, index) => `${index + 2}. ${step}`).join("\n");

  return `# ${title}

## Description

Add your project description here.

## Tech Stack

${techStackLines}

## How to Run

1. Clone the repo
${runSection}
`;
}

function createReadme(projectDir) {
  const readmePath = path.join(path.resolve(projectDir), "README.md");
  const content = generateReadmeContent(projectDir);
  fs.writeFileSync(readmePath, content, "utf8");
  return readmePath;
}

function openInEditor(filePath) {
  const absolutePath = path.resolve(filePath);

  if (commandExists("code")) {
    spawnSync(`code "${absolutePath}"`, { shell: true, stdio: "ignore" });
    return "Visual Studio Code";
  }

  if (process.platform === "win32") {
    spawnSync(`start "" "${absolutePath}"`, { shell: true, stdio: "ignore" });
    return "your default editor";
  }

  if (process.platform === "darwin") {
    spawnSync(`open "${absolutePath}"`, { shell: true, stdio: "ignore" });
    return "your default editor";
  }

  spawnSync(`xdg-open "${absolutePath}"`, { shell: true, stdio: "ignore" });
  return "your default editor";
}

module.exports = {
  createReadme,
  generateReadmeContent,
  hasReadme,
  openInEditor,
  scanProject,
};
