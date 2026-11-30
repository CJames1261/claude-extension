#!/usr/bin/env node
// Workflow Progress simulator: plays a sample chat, three sample Claude Code workflows and three background helpers
// in about a minute, so you can watch the extension work without running Claude or using tokens.
//
// It writes the same kind of files Claude Code writes, under
//   ~/.claude/projects/<this folder>/workflow-progress-sim/   (plus workflow-progress-sim.jsonl)
// and adds its run ids to ~/.claude/workflow-expected.json. Nothing in your project folder changes.
// --clean also forgets any Mark as checked or Dismiss clicks on the sample workflows.
//
// Usage (in VS Code's terminal, which starts in the folder VS Code has open):
//   node simulate.js            play it (about 1 minute) for the current folder
//   node simulate.js --slow     play it three times slower
//   node simulate.js --clean    remove everything the simulator wrote
//   node simulate.js <folder>   simulate for that folder instead

const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const CLEAN = args.includes('--clean');
const SPEED = args.includes('--slow') ? 3 : 1;
// VS Code's terminal opens in the folder VS Code has open, so that is the default.
const folder = path.resolve(args.find((a) => !a.startsWith('--')) || process.cwd());
const claude = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const projects = path.join(claude, 'projects');
const SESSION = 'workflow-progress-sim';
const expectedFile = path.join(claude, 'workflow-expected.json');
const stateFile = path.join(claude, 'workflow-progress-state.json');
const RUNS = ['wf_sim_review', 'wf_sim_tests', 'wf_sim_docs'];
const CHAT_ID = `${SESSION}-chat`;

// ---------------------------------------------------------------- the sample jobs (times in seconds)
const WORKFLOWS = [
  {
    id: 'wf_sim_review', name: 'review-sample-files', description: 'Sample: reviews five files, then double-checks what it found.',
    phases: ['Review', 'Double-check', 'Write summary'],
    tasks: [
      ['review:src/auth.ts', 'Review', 0, 7], ['review:src/api/users.ts', 'Review', 0, 10], ['review:src/api/orders.ts', 'Review', 0, 13],
      ['review:src/ui/Login.tsx', 'Review', 0, 17], ['review:src/ui/Cart.tsx', 'Review', 0, 20],
      ['check:auth and API', 'Double-check', 20, 30], ['check:UI components', 'Double-check', 20, 35],
      ['summary:write the report', 'Write summary', 35, 44],
    ],
  },
  {
    id: 'wf_sim_tests', name: 'fix-sample-tests', description: 'Sample: fixes four failing tests; one hits a problem and is resumed.',
    phases: ['Find failures', 'Fix', 'Run tests'],
    tasks: [
      ['find:failing tests', 'Find failures', 0, 5],
      ['fix:checkout.test.ts', 'Fix', 5, 12], ['fix:login.test.ts', 'Fix', 5, 16], ['fix:cart.test.ts', 'Fix', 5, 20],
      // fails at 24, then a resumed attempt (same task) runs 38-47
      ['fix:orders.test.ts', 'Fix', 5, 24, { fails: true, resumeAt: 38, resumeEnd: 47 }],
      ['run:full test suite', 'Run tests', 47, 56],
    ],
  },
  {
    id: 'wf_sim_docs', name: 'update-sample-docs', description: 'Sample: updates the README and setup guide.',
    phases: ['Draft', 'Proofread'],
    // The setup guide's helper finishes but says it couldn't do the job, so it shows as a problem with its reason.
    tasks: [['draft:README.md', 'Draft', 2, 10], ['draft:docs/setup.md', 'Draft', 2, 14, { answer: "I couldn't find docs/setup.md in this project, so I didn't change it. Create the file or tell me where the setup guide lives." }], ['proofread:README.md', 'Proofread', 14, 24]],
  },
];
// A sample chat: [start second, result second, tool, input]. The edit at 17s waits 15 seconds for its
// result, the way an edit looks while Claude waits for your OK. At 34s Claude starts the tests in the
// background and ends its reply at 37s, so the chat waits for results until the tests finish at 54s;
// then Claude picks up again on its own and finishes at 62s.
const CHAT_TITLE = 'Sample chat: add a sign-up page';
const CHAT = [
  [1, 2, 'Read', { file_path: 'src/App.tsx' }],
  [3, 4, 'Write', { file_path: 'src/pages/SignUp.tsx' }],
  [6, 15, 'Bash', { description: 'Install the form library' }],
  [17, 32, 'Edit', { file_path: 'src/App.tsx' }],
  [34, 35, 'Bash', { description: 'Run the tests', run_in_background: true }],
  [57, 58, 'Edit', { file_path: 'README.md' }],
];
const CHAT_BG = { at: 35, reply: 37, done: 54, task: 'simtests' }; // the background tests
const CHAT_END = 62;
const HELPERS = [
  ['Look up the VS Code webview API', 0, 18],
  ['Check which package versions are installed', 8, 30],
  ['Find where login errors are handled', 20, 45],
];
const END = 64;

// ---------------------------------------------------------------- where to write
function sanitize(p) {
  return p.replace(/[^a-zA-Z0-9]/g, '-');
}

// Claude Code may have created this project's folder with a different drive-letter case; reuse it.
function projectDir() {
  const want = sanitize(folder);
  let existing = [];
  try {
    existing = fs.readdirSync(projects);
  } catch {
    // no projects folder yet
  }
  const match = existing.find((n) => (process.platform === 'win32' ? n.toLowerCase() === want.toLowerCase() : n === want));
  return path.join(projects, match || want);
}

function readExpected() {
  try {
    return JSON.parse(fs.readFileSync(expectedFile, 'utf8').replace(/^﻿/, ''));
  } catch {
    return {};
  }
}

function writeExpected(map) {
  if (Object.keys(map).length === 0) fs.rmSync(expectedFile, { force: true });
  else fs.writeFileSync(expectedFile, JSON.stringify(map, null, 2) + '\n');
}

function clean(quiet) {
  let removed = 0;
  let dirs = [];
  try {
    dirs = fs.readdirSync(projects);
  } catch {
    // nothing to clean
  }
  for (const p of dirs) {
    for (const f of [path.join(projects, p, SESSION), path.join(projects, p, `${SESSION}.jsonl`), path.join(projects, p, `${CHAT_ID}.jsonl`)]) {
      if (fs.existsSync(f)) {
        fs.rmSync(f, { recursive: true, force: true });
        removed++;
      }
    }
  }
  const map = readExpected();
  if (RUNS.some((r) => r in map)) {
    RUNS.forEach((r) => delete map[r]);
    writeExpected(map);
  }
  try {
    const st = JSON.parse(fs.readFileSync(stateFile, 'utf8').replace(/^﻿/, ''));
    let changed = false;
    for (const m of [st.checked || {}, st.dismissed || {}]) for (const r of [...RUNS, `chat:${CHAT_ID}`]) if (r in m) changed = delete m[r];
    if (changed) fs.writeFileSync(stateFile, JSON.stringify(st, null, 2) + '\n');
  } catch {
    // no saved clicks
  }
  if (!quiet) console.log(removed ? 'Removed the simulated workflows.' : 'Nothing to remove.');
}

if (CLEAN) {
  clean(false);
  process.exit(0);
}

// ---------------------------------------------------------------- play
clean(true);
const dir = projectDir();
const sessionDir = path.join(dir, SESSION);
const sub = path.join(sessionDir, 'subagents');
const parent = path.join(dir, `${SESSION}.jsonl`); // only queue lines, so it never shows as a chat
fs.mkdirSync(sub, { recursive: true });
// The folder is recorded so a VS Code window open on a parent folder also picks it up.
fs.writeFileSync(parent, JSON.stringify({ type: 'queue-operation', operation: 'dequeue', timestamp: new Date().toISOString(), cwd: folder }) + '\n');
writeExpected({ ...readExpected(), ...Object.fromEntries(WORKFLOWS.map((w) => [w.id, w.tasks.length])) });

const line = (file, obj) => fs.appendFileSync(file, JSON.stringify(obj) + '\n');
const now = () => new Date().toISOString();

// Every event, as [second, action].
const events = [];
const running = new Set(); // log files to keep fresh while their task runs
for (const w of WORKFLOWS) {
  const runDir = path.join(sub, 'workflows', w.id);
  const journal = path.join(runDir, 'journal.jsonl');
  events.push([0, () => {
    fs.mkdirSync(runDir, { recursive: true });
    const phases = w.phases.map((p) => `{ title: ${JSON.stringify(p)} }`).join(', ');
    fs.writeFileSync(path.join(runDir, 'workflow.mjs'), `export const meta = { name: ${JSON.stringify(w.name)}, description: ${JSON.stringify(w.description)}, phases: [${phases}] };\n`);
  }]);
  w.tasks.forEach(([label, phase, start, end, extra], i) => {
    const key = `task-${i}`;
    const attempt = (agentId, from, to, fails, answer) => {
      const log = path.join(runDir, `agent-${agentId}.jsonl`);
      events.push([from, () => {
        line(journal, { type: 'started', agentId, key, label, phase, ts: now() });
        line(log, { type: 'progress', timestamp: now() });
        running.add(log);
      }]);
      events.push([to, () => {
        running.delete(log);
        if (fails) line(journal, { type: 'failed', agentId, error: 'Claude usage limit reached. Your limit resets at 5pm.', ts: now() });
        else line(journal, { type: 'result', agentId, result: answer || 'Done. The changes are ready for you to look at.', ts: now() });
      }]);
    };
    attempt(`${w.id}-${i}`, start, end, extra && extra.fails, extra && extra.answer);
    if (extra && extra.resumeAt) attempt(`${w.id}-${i}-resumed`, extra.resumeAt, extra.resumeEnd, false);
  });
}
HELPERS.forEach(([description, start, end], i) => {
  const id = `sim${i}`;
  const log = path.join(sub, `agent-${id}.jsonl`);
  events.push([start, () => {
    fs.writeFileSync(path.join(sub, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'general-purpose', description, toolUseId: `toolu_sim_${i}` }));
    line(log, { type: 'progress', timestamp: now() });
    running.add(log);
  }]);
  events.push([end, () => {
    running.delete(log);
    // How Claude Code reports a finished background helper to the chat that started it.
    line(parent, { type: 'queue-operation', operation: 'enqueue', timestamp: now(), content: `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>toolu_sim_${i}</tool-use-id>\n<status>completed</status>\n<summary>Agent "${description}" finished</summary>\n</task-notification>` });
  }]);
});
// The sample chat, written the way Claude Code saves a chat. Your message is a placeholder; the
// extension never shows messages, only what Claude does.
const chatFile = path.join(dir, `${CHAT_ID}.jsonl`);
const chatLine = (obj) => line(chatFile, { ...obj, sessionId: CHAT_ID, cwd: folder, timestamp: now() });
events.push([0, () => {
  chatLine({ type: 'user', message: { role: 'user', content: '(sample message)' } });
  line(chatFile, { type: 'ai-title', aiTitle: CHAT_TITLE, sessionId: CHAT_ID });
}]);
const bgOut = path.join(sessionDir, `${CHAT_BG.task}.output`);
CHAT.forEach(([start, end, name, input], i) => {
  const id = `toolu_simchat_${i}`;
  events.push([start, () => chatLine({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' } })]);
  if (input.run_in_background) {
    // How Claude Code answers a command started in the background, and later says it ended.
    events.push([end, () => {
      fs.writeFileSync(bgOut, 'running tests...\n');
      running.add(bgOut);
      chatLine({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `Command running in background with ID: ${CHAT_BG.task}. Output is being written to: ${bgOut}` }] }, toolUseResult: { backgroundTaskId: CHAT_BG.task } });
    }]);
    events.push([CHAT_BG.reply, () => chatLine({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '(sample reply)' }], stop_reason: 'end_turn' } })]);
    events.push([CHAT_BG.done, () => {
      running.delete(bgOut);
      const note = `<task-notification>\n<task-id>${CHAT_BG.task}</task-id>\n<tool-use-id>${id}</tool-use-id>\n<status>completed</status>\n<summary>Background command "Run the tests" completed (exit code 0)</summary>\n</task-notification>`;
      chatLine({ type: 'queue-operation', operation: 'enqueue', content: note });
      chatLine({ type: 'user', message: { role: 'user', content: note } });
    }]);
  } else {
    events.push([end, () => chatLine({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })]);
  }
});
events.push([CHAT_END, () => chatLine({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '(sample reply)' }], stop_reason: 'end_turn' } })]);
events.sort((a, b) => a[0] - b[0]);

const NOTES = [
  [0, 'A sample chat, three workflows and a background helper started. Watch the status bar (bottom right) and open the Claude Progress icon in the left bar.'],
  [27, 'The sample chat is "Waiting for your OK": its edit has not happened for 10 seconds, the way it looks when Claude asks permission.'],
  [14, 'In "Update sample docs", a helper said it could not find docs/setup.md: that task shows red with its reason.'],
  [24, 'A task in "Fix sample tests" hit the usage limit. Both now wait under "Needs your help" in the sidebar, with Resume and Dismiss buttons.'],
  [38, 'That workflow was resumed: the finished tasks are kept and only the failed one runs again.'],
  [37, 'The sample chat ended its reply while its tests run in the background: it says "Waiting for results" with a spinner, not "Waiting for you".'],
  [54, 'The background tests finished, so Claude picks up the sample chat again on its own.'],
  [CHAT_END, 'The sample chat finished: it now says "Waiting for you", with a "The results are in" pop-up.'],
  [END, 'All done. Try "Mark as checked" on a finished workflow and "Resume" or "Dismiss" on the one that needs help. Remove everything with: node simulate.js --clean'],
];

console.log(`Simulating for: ${folder}`);
console.log(`Writing to:     ${sessionDir}`);
console.log('Make sure VS Code has this folder open (reload the window once after installing the extension).\n');

const t0 = Date.now();
let next = 0;
let note = 0;
const tick = setInterval(() => {
  const t = (Date.now() - t0) / 1000 / SPEED;
  while (next < events.length && events[next][0] <= t) events[next++][1]();
  while (note < NOTES.length && NOTES[note][0] <= t) console.log(`[${String(Math.round(NOTES[note][0] * SPEED)).padStart(3)}s] ${NOTES[note++][1]}`);
  // Running tasks keep writing, so they show "Working on it" rather than "Still working".
  if (Math.floor(t * 4) % 8 === 0) for (const log of running) line(log, { type: 'progress', timestamp: now() });
  if (next >= events.length && note >= NOTES.length) clearInterval(tick);
}, 250);

process.on('SIGINT', () => {
  clearInterval(tick);
  console.log('\nStopped. The simulated workflows stay until you run: node simulate.js --clean');
  process.exit(0);
});
