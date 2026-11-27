---
name: resume-workflow
description: Recover a Claude Code workflow that stopped partway (usage limit, error, closed window or "Not responding" in Workflow Progress) without redoing finished work. Use when the user says "resume my workflow", "pick up where it left off", "the workflow stopped" or similar.
---

# Resume a stopped workflow

A workflow is a big job split into many smaller tasks run by helpers. When one stops early, the goal is to finish it while keeping every task that already finished. Never start the whole job over unless the user asks.

## 1. Find the stopped run

- If the user named a run (an id like `wf_...` or the job's name), use that one.
- Otherwise look at workflows started in this conversation. If there are none, look in Claude Code's data folder (`CLAUDE_CONFIG_DIR`, or `~/.claude`) under `projects/<this project>/*/subagents/workflows/<run id>/journal.jsonl`, and pick the most recently changed journal whose tasks are not all finished.
- In `journal.jsonl`, each `started` line is a task, and a `result` or `failed` line with the same `agentId` means it ended. A task with only a `started` line never finished.
- If more than one run could be the one, ask the user which, naming each by its job and how far it got.

Tell the user in one short line which workflow you found and how far it got, for example: "Found 'Review changes': 6 of 10 tasks done, stopped during step 2 (Double-check)."

## 2. Make sure it is not still running

If the run is still active in this session, stop it first (it must be stopped before it can be resumed). If it is running in another window, tell the user and stop there; do not start a second copy of the same job.

## 3. Resume it

**Same conversation that started it:** run the Workflow tool again with `resumeFromRunId` set to the old run id and the same script (use the saved `scriptPath` if you have it). Do not change the instructions of tasks that already finished: finished tasks return their saved results only while their instructions are unchanged, and any edited task runs again. Edit only what needs fixing in the unfinished part. Editing an unfinished task is fine, but it then counts as a new task: Workflow Progress 0.6.1 or later hides the old attempt, while older versions show both. When a note applies to several unfinished tasks (for example "reuse the files from the earlier attempt"), prefer passing it as shared input to the workflow over editing each task's instructions.

**A different conversation (the original chat was closed):** resuming only works in the conversation that started the run. Instead:

1. Collect the finished results. Read the `result` lines in `journal.jsonl`; if a result is not stored there, read the last assistant message in that task's `agent-<agentId>.jsonl` in the same folder.
2. Start a new workflow that does only the unfinished tasks, and give it the finished results as input where later steps need them.
3. Before running it, tell the user that this is a fresh run that skips the finished work, and roughly how many tasks it will run.

## 4. Check before running

- Do not run any task that already finished. A cut-off task is replaced by its new attempt, never run twice in parallel.
- If tasks failed because of the usage limit, they need no changes; just run them again.
- If a task failed because of an error in its instructions, fix only that task.

## 5. Report back

When the run ends, tell the user in plain words: how many tasks were kept from before, how many ran now, and whether anything still failed. Avoid run ids unless the user asks for them.
