# claude-extension

VS Code extensions and add-ons for Claude Code. See [Claude extensions](Claude%20extensions/) for what's included.

[![Workflow Progress demo](Claude%20extensions/workflow-progress/images/demo-poster.png)](Claude%20extensions/workflow-progress/images/workflow-progress-demo.mp4)

[Watch the Workflow Progress demo](Claude%20extensions/workflow-progress/images/workflow-progress-demo.mp4) (44 seconds, no sound).

## What you see

**Every chat:** each Claude Code chat in your project shows what Claude is doing right now ("Editing App.tsx", "Running a command: run the tests"), tells you when Claude is **waiting for your OK**, and pops up when it finishes. No workflows or ultracode needed.

[![A chat while Claude works, and its timeline of steps](Claude%20extensions/workflow-progress/images/chat-activity.png)](Claude%20extensions/workflow-progress/README.md#chats)

**Bigger jobs:** the sidebar sorts workflows into **Needs your help**, **Working now**, **Finished: check the results** and **Checked**, with buttons to **Resume**, **Dismiss** or **Mark as checked**. When a task can't be done, it turns red and shows why.

[![The sidebar groups while Claude works and after the workflows finish](Claude%20extensions/workflow-progress/images/sidebar-groups.png)](Claude%20extensions/workflow-progress/README.md#the-sidebar-groups)

How chats, groups, buttons and colors work is explained in the [Workflow Progress README](Claude%20extensions/workflow-progress/README.md#chats).

## Install Workflow Progress

1. Get a copy of this repo: click **Code → Download ZIP** above and unzip it, or run `git clone https://github.com/CJames1261/claude-extension.git`.
2. Open PowerShell in the repo's top folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File ".\Claude extensions\workflow-progress\install.ps1"
   ```

   On Mac or Linux, copy the files into VS Code's extensions folder instead:

   ```bash
   dst=~/.vscode/extensions/local.workflow-progress
   mkdir -p "$dst/images"
   cp "Claude extensions/workflow-progress/"{extension.js,package.json,README.md} "$dst/"
   cp "Claude extensions/workflow-progress/images/activity.svg" "$dst/images/"
   ```

3. In each open VS Code window, open the Command Palette (Ctrl+Shift+P, or Cmd+Shift+P on Mac) and run **Developer: Reload Window**.

The progress icon appears in VS Code's left bar, and workflows show in the status bar as soon as Claude Code starts one.

**Try it without Claude:** with the repo's top folder open in VS Code, run this in VS Code's terminal (needs Node.js). It plays three sample workflows in about a minute, using no tokens and changing nothing in your project:

```powershell
node ".\Claude extensions\workflow-progress\simulate.js"
```

Run it again with `--clean` to remove the sample workflows. To update later, get the latest copy of this repo and repeat steps 2 and 3. The optional resume-workflow skill and CLAUDE.md lines are explained in [Claude extensions](Claude%20extensions/README.md#add-the-skill-and-claudemd-lines).
