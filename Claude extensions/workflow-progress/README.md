# Workflow Progress

See what Claude Code is doing in the project open in VS Code, in plain words: in every chat, and in bigger jobs Claude splits up (workflows and helpers).

![The Claude Progress sidebar and progress tab with three workflows](images/sidebar-and-progress.png)

_The sidebar and progress tab with three test workflows. The window frame around them is a mock-up of VS Code._

## Demo video

[![Watch the 44-second demo](images/demo-poster.png)](images/workflow-progress-demo.mp4)

[Watch the demo (MP4, 44 seconds, no sound)](images/workflow-progress-demo.mp4): three workflows tracked in the status bar, the Claude Progress sidebar, a workflow's progress tab with its steps and tasks, the status bar hover and picker, a task that stops with a problem, and resuming it with "resume my workflow". Everything shown inside the sidebar, progress tab, status bar, hover and picker is the extension's real output for sample workflow files; the window frame and chat are a mock-up of VS Code.

## What you get

* **Your chats:** every Claude Code chat in this project today, with what Claude is doing right now ("Editing train_models.py", "Running a command: run the tests"), when it's waiting for your OK, and when it's your turn. See [Chats](#chats).
* **Claude Progress sidebar:** click the progress icon in VS Code's left bar to see your chats and workflows sorted into groups (below). Workflows have their own progress bar, the step they are on and how many tasks are done. Click one to open its full progress.
* **Progress tab:** the full view of the chat or workflow you picked: for a chat, a timeline of its latest steps; for a workflow, a large progress bar, each step, every task, and a "What do these words mean?" section. "Show everything" puts them all on one page.
* **Status bar (bottom right):** what Claude is doing now, for example `Claude: Editing App.tsx` or `Claude needs you: wants to edit App.tsx`, and one item for all workflows, for example `3 workflows ▰▰▰▰▰▱▱▱ 67% · 2 working · 1 needs attention`. Click either to see more. A workflow is a bigger job Claude splits into many smaller tasks.
* **Hover** over the status bar item for every workflow's progress at a glance.
* **Helpers** shows extra AI helpers Claude started on its own, outside a workflow.
* Each VS Code window only follows the project open in it, so several windows on different projects don't mix.

Names come from the workflow's own description. When none is recorded, the item shows the chat's title and the time the workflow started.

## Chats

![A chat waiting for background results, and its timeline of steps](images/chat-activity.png)

_A sample chat from `simulate.js` waiting for its tests to finish, in the sidebar (left) and its full view (right). Everything inside the sidebar and the tab is the extension's real output; the window frame is a mock-up of VS Code._

Every chat you have with Claude Code in this project shows up under **Chats today**, whether it uses workflows, helpers, ultracode or none of them. Each chat shows:

* **What Claude is doing now**, in plain words: "Editing App.tsx", "Running a command: run the tests", "Searching the web".
* **Its status:**

  | Status | What it means |
  | --- | --- |
  | **Working on it** (blue) | Claude is busy. |
  | **Still working** (blue) | One step has been running for over 30 seconds. Long commands, like installs or training a model, often do. If it's a command that needs your OK, Claude is waiting for you in the chat. |
  | **Waiting for your OK** (amber) | Claude wants to do something, like edit a file, and is waiting for you to allow it in the Claude Code chat. Editing a file takes about a second, so if an edit hasn't happened after 10 seconds, Claude is almost surely waiting for you. Also shown when Claude asks you a question or shows you its plan. |
  | **Waiting for results** (blue, spinning) | Claude finished its reply but **isn't done**: it started something that keeps running in the background, like training a model, a long test run or a recording, and is waiting for the results. Underneath, you see what is still running, when it started and when it last wrote any output. When it finishes, Claude continues on its own, and a pop-up says "The results are in". |
  | **Waiting for you** (green) | Claude finished its reply and nothing is running anymore. It's your turn. |
  | **Not responding** (amber) | Nothing has happened for over 30 minutes in the middle of a step. Claude may have been closed or hit its usage limit. |

* **A running tally:** how many files Claude changed and commands it ran in that chat, and when the chat started.
* **Click the chat** for a timeline of its latest steps with times.

A pop-up tells you when a chat **needs your OK**, when **background results are in** and Claude has finished, and when Claude **finishes a reply it worked on for at least a minute**, so you can do something else while it works. Turn them off with the `notifyAboutChats` setting.

Chats stay in the list for the rest of the day. **Dismiss** hides one you're done with. It doesn't close or delete the chat in Claude, and it comes back if Claude starts working in it again. In the status bar, a chat shows while Claude works and for 10 minutes after it finishes.

The extension only looks at which tools Claude uses, which files they touch and the short descriptions Claude gives its commands. It never shows your messages or Claude's replies.

## The sidebar groups

![The sidebar while Claude works, and after the workflows finish](images/sidebar-groups.png)

_The sidebar with the samples from `simulate.js`: while Claude works (left), with the chat waiting for your OK, and after the workflows finish, with one marked as checked (right). Everything inside the sidebar is the extension's real output; the window frame is a mock-up of VS Code._

The sidebar sorts everything so you can see at a glance what needs you:

| Group | What it means | Buttons |
| --- | --- | --- |
| **Chats today** | Your chats with Claude in this project, the busy ones and those waiting on you first. See [Chats](#chats). | **Dismiss** |
| **Needs your help** (red) | The workflow stopped before it was done: a task had a problem, it stopped responding, or Claude was closed partway. | **Resume** and **Dismiss** |
| **Working now** (blue) | Claude is still working on it. Nothing to do yet. | none |
| **Finished: check the results** (green) | Claude says it's done. Look at what changed (try it, or read the changes), then mark it as checked. | **Mark as checked** |
| **Checked** (folded away) | You looked and it's fine. It disappears on its own 2 hours later. | **Undo** |

What the buttons do:

* **Resume** copies a short message for Claude, like `Resume my workflow "Update sample docs"`. Paste it into Claude Code's chat and press Enter. Claude picks up where the workflow stopped and keeps the tasks that already finished. Use the chat that started the workflow if it's still open. If you installed the [resume-workflow skill](../skills/resume-workflow/SKILL.md), Claude also asks you what to do about tasks it couldn't do instead of retrying them blindly.
* **Dismiss** hides a workflow you no longer care about. A message with **Undo** pops up in case you clicked by mistake.
* **Mark as checked** moves a finished workflow to Checked. Nothing counts as checked until you click: "Finished" only means Claude says it's done.
* **Undo** on a checked workflow moves it back to "Finished: check the results".

A number on the sidebar icon shows how many things are waiting on you: workflows needing help or waiting to be checked, and chats waiting for your OK. Workflows waiting on you stay for up to 7 days, so they're still there after a weekend or a usage limit. If a workflow you dismissed or checked starts working again (for example, you resumed it), it comes back on its own. The status bar only shows workflows that are running or stopped in the last 2 hours.

## When a task can't be done

![A workflow with a task that could not be done, and its reason](images/problem-reason.png)

_The progress tab for a sample workflow where one helper couldn't find the file it was asked to change._

Every task ends up green or red:

* **Done** (green): the helper finished and handed back its answer. Whether the answer is right is still yours to check, which is what **Mark as checked** is for.
* **Problem** (red): the task could not be done, and the reason is shown under it. This happens when:
  * the task hit an error or the usage limit (for example "Claude hit its usage limit before this task finished"),
  * the helper finished but said it couldn't do the job (for example "I couldn't find docs/setup.md in this project"),
  * or the helper handed back an empty answer.

To spot the second case, the extension reads how each answer starts and looks for phrases like "I couldn't…", "Unable to…" or "I don't have access…". Answers that mention a problem only in the middle, or good news like "I couldn't find any bugs", stay green. It's a careful guess, so once in a while it may miss one.

When a workflow has a problem, it moves to **Needs your help**. Click **Resume** to have Claude pick it up again.

## Install

See the [main README](../README.md#install).

## Try it without Claude

`simulate.js` plays a sample chat, three sample workflows and three background helpers in about a minute: the chat stops for your OK partway and then finishes; one workflow hits the usage limit and is resumed, and in another a helper says it couldn't find a file, so you can see the sidebar groups, the reasons and the buttons. It doesn't run Claude, uses no tokens and changes nothing in your project: it only writes sample progress files under `~/.claude/projects/<your folder>/workflow-progress-sim/` and adds its task counts to `~/.claude/workflow-expected.json`. It simulates for the folder the terminal is in (or pass a folder), so run it in VS Code's terminal, which starts in the folder VS Code has open (requires Node.js). With the `Claude extensions` folder open:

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
| `notifyAboutChats` | on | Pop-ups when a chat needs your OK, and when Claude finishes a reply it worked on for at least a minute. |
| `hideAfterMinutes` | 120 | How long a workflow stays in the status bar after it stops, and in the sidebar after you mark it as checked. |
| `keepDays` | 7 | How many days a workflow that needs your help, or that you haven't checked, stays in the sidebar. 0 keeps it until you dismiss it or mark it as checked. |
| `stalledAfterMinutes` | 30 | When a task counts as "Not responding". |
| `scope` | `workspace` | `workspace` follows only this window's project; `all` follows every project. |
| `claudeDirectory` | empty | Where Claude Code keeps its data, if not the standard place. |

## Privacy

Reads Claude Code's local files only and makes no network requests. For chats, it reads which tools Claude uses, the names of the files they touch and the short descriptions Claude gives its commands; it never shows your messages or Claude's replies. To spot workflow tasks that couldn't be done, it looks at how each workflow task's answer starts and shows that one sentence as the reason; it never shows the rest of an answer, and nothing leaves your computer. It writes two small files: `~/.claude/workflow-progress-state.json` when you click Mark as checked, Dismiss or Undo, and `~/.claude/workflow-expected.json` when you use "Set Number of Tasks for a Workflow".
