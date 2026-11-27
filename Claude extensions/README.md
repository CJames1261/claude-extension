# Claude extensions

VS Code extensions that make it easier to follow what Claude Code is doing, written for people who build with Claude and don't want to read logs.

| Extension | What it does |
| --- | --- |
| [Workflow Progress](workflow-progress/) | Progress bars in VS Code for Claude Code workflows and background helpers, in plain words, with a progress panel. |

Also included, for Claude Code itself:

| Item | What it does |
| --- | --- |
| [resume-workflow skill](skills/resume-workflow/SKILL.md) | Say "resume my workflow" and Claude picks up a stopped workflow where it left off, keeping every task that already finished. |
| [CLAUDE.md lines](claude-md/workflow-recovery.md) | Standing instructions so Claude offers to resume stopped workflows on its own, never reruns finished tasks, and describes progress in plain words. |

The extension shows you when a workflow stopped ("Stopped with a problem" or "Not responding"); the skill is what you ask Claude to fix it.

**Demo:** [watch a 44-second click-through of Workflow Progress](workflow-progress/images/workflow-progress-demo.mp4) (MP4, no sound).

## Install

The easiest way is the `.vsix` file on the [Releases](../../releases) page:

1. Download `workflow-progress-<version>.vsix`.
2. In VS Code, open the Command Palette (Ctrl+Shift+P, or Cmd+Shift+P on Mac) and run **Extensions: Install from VSIX...**.
3. Pick the downloaded file, then run **Developer: Reload Window**.

On Windows you can also install straight from a copy of this repo:

```powershell
powershell -ExecutionPolicy Bypass -File ".\workflow-progress\install.ps1"
```

## Add the skill and CLAUDE.md lines

From a copy of this repo, in PowerShell:

```powershell
# The skill, for every project on this computer
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\skills\resume-workflow" | Out-Null
Copy-Item -Force ".\skills\resume-workflow\SKILL.md" "$env:USERPROFILE\.claude\skills\resume-workflow\"

# The CLAUDE.md lines, for every project on this computer
Add-Content "$env:USERPROFILE\.claude\CLAUDE.md" (Get-Content ".\claude-md\workflow-recovery.md" -Raw)
```

To use them in one project only, copy the skill folder into that project's `.claude\skills\` folder and add the lines to that project's `CLAUDE.md` instead. On Mac or Linux, copy the same files into `~/.claude/skills/` and `~/.claude/CLAUDE.md`. Start a new Claude Code session afterwards. To update the skill later, pull the latest version of this repo and run the skill commands again; run the CLAUDE.md command only once, since it adds the lines each time.

## Token use

* **Workflow Progress extension: no tokens.** It runs inside VS Code and only reads files Claude Code already writes to your computer. It never calls Claude or any other AI and makes no network requests, so it does not count against your usage.
* **CLAUDE.md lines: about 170 tokens per Claude Code session**, because Claude reads CLAUDE.md at the start of every session.
* **resume-workflow skill: about 70 tokens per session** while unused, since Claude only sees its one-line description. About 900 tokens more when you use it to resume a workflow.

These figures are estimates based on the size of the files. The skill and CLAUDE.md lines are optional: install only the extension if you want to keep usage at zero. Resuming usually saves tokens overall, because finished tasks are not redone.

## License

MIT. See [LICENSE](LICENSE).
