# Workflow Progress

See what Claude Code is working on in the project open in VS Code, in plain words.

![The Claude Progress sidebar and progress tab with three workflows](images/sidebar-and-progress.png)

_The sidebar and progress tab with three test workflows. The window frame around them is a mock-up of VS Code._

## Demo video

[![Watch the 44-second demo](images/demo-poster.png)](images/workflow-progress-demo.mp4)

[Watch the demo (MP4, 44 seconds, no sound)](images/workflow-progress-demo.mp4): three workflows tracked in the status bar, the Claude Progress sidebar, a workflow's progress tab with its steps and tasks, the status bar hover and picker, a task that stops with a problem, and resuming it with "resume my workflow". Everything shown inside the sidebar, progress tab, status bar, hover and picker is the extension's real output for sample workflow files; the window frame and chat are a mock-up of VS Code.

## What you get

* **Claude Progress sidebar:** click the progress icon in VS Code's left bar to see every workflow stacked top to bottom, each with its own progress bar, the step it is on and how many tasks are done. Click one to open its full progress.
* **Progress tab:** the full view of the workflow you picked: a large progress bar, each step, every task, and a "What do these words mean?" section. "Show everything" puts all workflows on one page.
* **Status bar (bottom right):** one item for all workflows, for example `3 workflows ▰▰▰▰▰▱▱▱ 67% · 2 working · 1 needs attention`. Click it for a list of workflows to pick from. A workflow is a bigger job Claude splits into many smaller tasks.
* **Hover** over the status bar item for every workflow's progress at a glance.
* **Helpers** shows extra AI helpers Claude started on its own, outside a workflow.
* Each VS Code window only follows the project open in it, so several windows on different projects don't mix. Finished workflows stay for 2 hours.

Names come from the workflow's own description. When none is recorded, the item shows the chat's title and the time the workflow started.

## What "Done" means

A task shows as done when its helper handed back an answer. That means it finished trying, not that it succeeded: a helper that reports "I couldn't do this" still counts as done here, and the extension never checks whether an answer is right. "Stopped with a problem" means the task ended with an error before handing anything back. When you resume a workflow, the resume-workflow skill reads the answers. It reruns tasks that were only cut off, and it asks you about tasks that could not be done instead of retrying them.

## Install

See the [main README](../README.md#install).

## Try it without Claude

`simulate.js` plays three sample workflows (one stops with a problem and is resumed) and three background helpers in about a minute. It doesn't run Claude, uses no tokens and changes nothing in your project: it only writes sample progress files under `~/.claude/projects/<your folder>/workflow-progress-sim/` and adds its task counts to `~/.claude/workflow-expected.json`. It simulates for the folder the terminal is in (or pass a folder), so run it in VS Code's terminal, which starts in the folder VS Code has open (requires Node.js). With the `Claude extensions` folder open:

```powershell
node .\workflow-progress\simulate.js          # about 1 minute
node .\workflow-progress\simulate.js --slow   # three times slower
node .\workflow-progress\simulate.js --clean  # remove everything it wrote
```

With the repository's top folder open, use `".\Claude extensions\workflow-progress\simulate.js"` as the path instead.

## Settings

Search "Workflow Progress" in VS Code Settings.

| Setting | Default | What it does |
| --- | --- | --- |
| `statusBarLayout` | `combined` | `combined` shows one status bar item for all workflows; `separate` shows one item each, side by side. |
| `maxWorkflowItems` | 4 | With `separate`: most workflows shown in the status bar; the rest are grouped into "+N more workflows". |
| `showStageInStatusBar` | on | Show which step each workflow is on. |
| `hideAfterMinutes` | 120 | When a finished workflow disappears. |
| `stalledAfterMinutes` | 30 | When a task counts as "Not responding". |
| `scope` | `workspace` | `workspace` follows only this window's project; `all` follows every project. |
| `claudeDirectory` | empty | Where Claude Code keeps its data, if not the standard place. |

## Privacy

Reads Claude Code's local files only. It never reads or shows what helpers wrote, and makes no network requests. The only file it writes is `~/.claude/workflow-expected.json`, and only when you use "Set Number of Tasks for a Workflow".
