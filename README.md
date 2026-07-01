# ship-tool

Publish a local project to GitHub in one command — from the terminal or a simple GUI.

`ship-tool` automates the boring parts of going from a folder on your machine to a live GitHub repository: checking prerequisites, creating `.gitignore`, optionally generating a `README.md` with local Ollama, initializing git, committing, creating the remote repo, and pushing.

## Features

- **One-command publish** — `git init`, stage, commit, `gh repo create`, and push
- **CLI and GUI** — use `ship-tool` in the terminal or `ship-tool-gui` in your browser
- **Windows BAT launchers** — double-click `ship-tool.bat` or `ship-tool-gui.bat`
- **Smart `.gitignore`** — auto-creates a standard ignore file for Node.js, Python, `.env`, and virtual environments
- **Ollama README generation** — optionally generate `README.md` locally via [Ollama](https://ollama.com) (no API keys, fully offline)
- **Stale remote recovery** — detects broken or outdated `origin` remotes and fixes them automatically
- **Colored terminal output** — clear success, warning, and error messages at every step

## Prerequisites

| Tool | Purpose |
|------|---------|
| [Node.js](https://nodejs.org/) 18+ | Runs ship-tool |
| [Git](https://git-scm.com/) | Version control |
| [GitHub CLI](https://cli.github.com/) | Create repos and authenticate |

Optional (for AI README generation):

| Tool | Purpose |
|------|---------|
| [Ollama](https://ollama.com/) | Local LLM for README generation |
| `llama3` model | `ollama pull llama3` |

### Authenticate GitHub CLI

```powershell
gh auth login
```

### Start Ollama (optional)

```powershell
ollama serve
ollama pull llama3
```

## Installation

Clone or download this repo, then install globally:

```powershell
cd path\to\ship-tool
npm install -g .
```

Verify:

```powershell
ship-tool --version
ship-tool-gui
```

## Usage

### CLI

Navigate to the project you want to publish, then run:

```powershell
cd C:\path\to\your-project
ship-tool
```

You will be prompted for:

1. **README** — generate one with Ollama? `(y/n)`
2. **Repository name** — defaults to the current folder name
3. **Visibility** — `public` or `private`

Then ship-tool handles the rest.

### GUI

```powershell
ship-tool-gui
```

Or double-click `ship-tool-gui.bat`. A browser window opens at `http://localhost:3847` where you can:

- Pick a project folder
- Set the repository name and visibility
- Click **Publish to GitHub**

### Windows BAT files

| File | Action |
|------|--------|
| `ship-tool.bat` | Run the CLI |
| `ship-tool-gui.bat` | Open the GUI |

Run BAT files from the project folder you want to publish, or pass a folder path to the GUI launcher:

```powershell
ship-tool-gui.bat "C:\path\to\your-project"
```

## What ship-tool does

1. Checks that `git` and `gh` are installed and authenticated
2. Offers to generate `README.md` with Ollama (if missing)
3. Creates `.gitignore` if one does not exist
4. Resolves stale or conflicting git remotes
5. Runs `git init` (if needed)
6. Stages all files and creates an initial commit
7. Creates the GitHub repository and pushes your code

## Project structure

```
ship-tool/
├── bin/
│   ├── ship-tool.js       # CLI entry point
│   └── ship-tool-gui.js   # Local web GUI
├── lib/
│   ├── ship-core.js       # Git, gh, and publish logic
│   └── readme.js          # Ollama README generation
├── ship-tool.bat          # Windows CLI launcher
├── ship-tool-gui.bat      # Windows GUI launcher
└── package.json
```

## Troubleshooting

**Ollama is not running**

```
✗ Ollama is not running. Start it with: ollama serve
```

**This directory already has a git remote**

ship-tool will try to fix stale remotes automatically. If the remote points to a different existing repo, remove it manually:

```powershell
git remote remove origin
```

**BAT file loops or crashes**

Make sure you are running the latest `ship-tool.bat` from this repo. It should call Node directly and not invoke itself recursively.

## Uninstall

```powershell
npm uninstall -g ship-tool
```

## License

MIT
