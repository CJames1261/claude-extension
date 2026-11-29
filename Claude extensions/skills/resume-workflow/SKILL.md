---
name: resume-workflow
description: Recover a Claude Code workflow that stopped partway (usage limit, error, closed window or "Not responding" in Workflow Progress) without redoing finished work. Use when the user says "resume my workflow", "pick up where it left off", "the workflow stopped" or similar.
---

# Resume a stopped workflow

A workflow is a big job split into many smaller tasks run by helpers. When one stops early, the goal is to finish it while keeping every task that already finished. Never start the whole job over unless the user asks.

## 1. Find the stopped run

- If the user named a run (an id like `wf_...` or the job's name), use that one.
- Otherwise look at workflows started in this conversation. If there are none, look in Claude Code's data folder (`CLAUDE_CONFIG_DIR`, or `~/.claude`) under `projects/<this project>/*/subagents/workflows/<run id>/journal.jsonl`, and pick the most recently changed journal whose tasks are not all finished.
- In `journal.jsonl`, each `started` line is a task. Only a `result` line with the same `agentId` means it finished. A `failed` line means it ended without finishing, and a task with only a `started` line was cut off.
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
- Look at each finished result before keeping it. If it is empty, or says the helper could not do the task (for example "I couldn't find…", "no access to…", "usage limit reached"), treat it like a task that could not be done, below.
- For each task that did not finish, find out why (the `failed` line's error, or the end of its `agent-<agentId>.jsonl`), then:
  - **Bad luck** (usage limit, closed window, crash, cut off): run it again unchanged.
  - **A mistake in its instructions:** fix only that task, then run it.
  - **It could not be done** (a missing file, no access, something that doesn't exist, or an impossible ask): do not run it again. Tell the user in plain words what it could not do and why, and ask whether to change the task, skip it, or leave it for them.
- Retry a task at most once. If it fails again, stop and tell the user instead of trying a third time.

## 5. Report back

When the run ends, tell the user in plain words: how many tasks were kept from before, how many ran now, which tasks could not be done and why, and whether anything still failed. Avoid run ids unless the user asks for them.
