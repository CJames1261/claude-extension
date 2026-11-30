# Changelog

## 0.8.0
* **Chats:** every Claude Code chat in the project today now shows in the sidebar under "Chats today" and in the status bar, with or without workflows or ultracode. Each one shows what Claude is doing now in plain words ("Editing App.tsx", "Running a command: run the tests"), its status, how many files it changed and commands it ran, and a timeline of its latest steps when you click it. Dismiss hides a chat without closing it.
* **Waiting for your OK:** when Claude wants to edit a file and nothing has happened for 10 seconds, the chat turns amber and says so, since Claude is almost surely waiting for you to allow it. A question or a plan waiting for you shows the same way. Commands running over 30 seconds say "or waiting for your OK", since a long command and a permission prompt look the same.
* **Waiting for results:** when Claude ends its reply while something it started keeps running in the background (a long command, a training run, a recording), the chat shows a spinner and "Waiting for results to continue" instead of "Waiting for you", with what is still running and when it last wrote output. It switches back once the job ends and Claude has finished.
* **Pop-ups** when a chat needs your OK, when background results are in and Claude has finished, and when Claude finishes a reply it worked on for at least a minute (`notifyAboutChats`).
* The sidebar icon's number also counts chats waiting for your OK. The sidebar section is now called "Activity".
* The simulator plays a sample chat too.

## 0.7.0
* The sidebar sorts workflows into groups: **Needs your help**, **Working now**, **Finished: check the results** and **Checked**. A number on the sidebar icon shows how many are waiting on you.
* Workflows that stopped, or that finished and you haven't checked, stay in the sidebar for up to 7 days (`keepDays`) instead of disappearing after 2 hours. The status bar still only shows recent ones.
* New buttons: **Resume** copies a message to paste into Claude Code so it picks up where the workflow left off; **Dismiss** hides a workflow (with Undo); **Mark as checked** moves a finished workflow to Checked. Your clicks are saved in `~/.claude/workflow-progress-state.json`. A workflow that does anything new after you click shows again.
* A task whose helper says it couldn't do the job (for example "I couldn't find docs/setup.md") or hands back an empty answer now shows as a problem in red instead of Done, with the helper's reason. Tasks that hit an error or the usage limit also show why they stopped. "I couldn't find any bugs" still counts as done.
* "Done" now means the helper finished and handed back an answer. Whether the answer is right is still yours to check, which is what Mark as checked is for.

## 0.6.3
* "Working on it" and "Still working" are always blue. The blue used to come from the theme's progress bar color, which some themes make grey, and "Still working" was grey on purpose. Only "Stopped before finishing" is grey now.
* New `simulate.js`: plays three sample workflows and three background helpers in about a minute, so you can try the extension without running Claude. See the README.

## 0.6.2
* Background helpers now show "Done" when they finish. Claude Code doesn't mark a helper as finished in its own files, so the extension reads the result from the chat that started it, for helpers run in the foreground and in the background. Before this, finished helpers showed "Working on it" and then "Not responding".
* A helper that hit an error shows "Problem" and no longer counts toward the Helpers progress bar.
* Helper times come from the helper's own log entries, so old helpers whose files were copied or touched later no longer come back as active.

## 0.6.1
* When a stopped workflow is resumed after its instructions were edited, the old unfinished attempt of a task no longer shows next to the new one. Tasks that really run side by side under the same name still all show.

## 0.6.0
* New Claude Progress sidebar: workflows stacked top to bottom with real progress bars; click one to open it.
* The progress tab shows the workflow you picked, with "Show everything" for all of them.
* The status bar shows one item for all workflows; click it to pick one. The old side-by-side layout is the `separate` option of the new `statusBarLayout` setting.

## 0.5.0
* Workflows are named after their job instead of a run id; steps and states use plain words.
* New progress panel with real progress bars, steps, tasks and a glossary.
* Segmented progress bars and percentages in the status bar.
* A task that hits a problem no longer counts toward progress.

## 0.4.0
* Shows every workflow running in the project, one status bar item each, with the step it is on.
* Extra workflows group into a "+N more" item.

## 0.3.0
* Each VS Code window follows only the project open in it.
* New `scope` setting (`workspace` or `all`).
