// Workflow Progress
// Shows what Claude Code is working on, in plain words, for the repo open in this VS Code window.
//   1. Workflows: one progress bar per workflow (a big job Claude splits into many smaller tasks),
//      named after the job, with the step it is on. Read from
//      ~/.claude/projects/*/*/subagents/workflows/*/journal.jsonl (started, result and failed events).
//      The job's name, description and step names come from the workflow script's "meta" block,
//      found in the run folder, the script path recorded in the session transcript, or the
//      transcript itself; without one, the session's title and start time are used.
//      Expected totals per run id come from ~/.claude/workflow-expected.json ({ "wf_...": 24 }).
//   2. Helpers: single background agents started outside a workflow, read from
//      ~/.claude/projects/*/*/subagents/agent-*.meta.json and the modification time of the transcript.
//   3. A "Claude Progress" sidebar with every workflow stacked top to bottom, and a progress tab
//      (click a workflow) with real progress bars, steps and tasks for the one you pick.
// Agent output text is never read, shown or stored. No network, no dependencies; the only write is
// the expected-count file when you use the "Set Number of Tasks" command.

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

let agItem, timer;
let panel = null;
const wfItems = []; // one status bar item per visible workflow, created as needed
let lastRuns = [];
let lastAgents = null;

function activate(context) {
  agItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 97);
  agItem.command = { command: 'workflowProgress.showAgents', title: 'Open progress', arguments: ['helpers'] };
  context.subscriptions.push(
    agItem,
    { dispose: () => wfItems.splice(0).forEach((i) => i.dispose()) },
    { dispose: () => panel && panel.dispose() },
    vscode.commands.registerCommand('workflowProgress.refresh', refresh),
    vscode.commands.registerCommand('workflowProgress.showAgents', (target) => openPanel(target)),
    vscode.commands.registerCommand('workflowProgress.showSingleAgents', () => openPanel('helpers')),
    vscode.commands.registerCommand('workflowProgress.setExpected', setExpected),
    vscode.commands.registerCommand('workflowProgress.pickWorkflow', pickWorkflow),
    vscode.window.registerWebviewViewProvider('workflowProgress.sidebar', sidebarProvider),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('workflowProgress')) schedule();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      cwdCache.clear();
      refresh();
    }),
    { dispose: () => timer && clearInterval(timer) }
  );
  schedule();
}

function deactivate() {
  if (timer) clearInterval(timer);
}

// Workflow items sit left of the Helpers item, the busiest or newest workflow leftmost.
function wfItem(i) {
  while (wfItems.length <= i) {
    wfItems.push(vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98 - wfItems.length * 0.01));
  }
  return wfItems[i];
}

function cfg() {
  return vscode.workspace.getConfiguration('workflowProgress');
}

function claudeDir() {
  const custom = cfg().get('claudeDirectory', '');
  if (custom) return custom;
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function schedule() {
  if (timer) clearInterval(timer);
  const secs = Math.max(2, cfg().get('refreshIntervalSeconds', 5));
  timer = setInterval(refresh, secs * 1000);
  refresh();
}

function safeDir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- per-window scoping
// Claude Code stores each session under ~/.claude/projects/<sanitized cwd>, where every character
// other than A-Z, a-z, 0-9 becomes "-" and names past 200 characters are cut and given a hash suffix.
// Each VS Code window only reads the project folders that belong to its own workspace folders, so
// two windows on two repos show their own runs.

const IS_WIN = process.platform === 'win32';
const MAX_SANITIZED = 200;
const cwdCache = new Map(); // project dir name -> cwd recorded in its transcripts ('' when unknown)

function fold(s) {
  return IS_WIN ? s.toLowerCase() : s;
}

function sanitize(p) {
  return p.replace(/[^a-zA-Z0-9]/g, '-');
}

function normPath(p) {
  let n = path.resolve(p);
  if (n.length > 1 && (n.endsWith('/') || n.endsWith('\\'))) n = n.slice(0, -1);
  return fold(n);
}

function isInside(child, parent) {
  const c = normPath(child);
  const p = normPath(parent);
  return c === p || c.startsWith(p + path.sep);
}

function workspaceFolderPaths() {
  return (vscode.workspace.workspaceFolders || [])
    .filter((f) => f.uri.scheme === 'file')
    .map((f) => f.uri.fsPath);
}

// Reads the "cwd" field from the newest session transcript in a project dir (first 64 KB only).
function projectCwd(projectDir, project) {
  if (cwdCache.has(project) && cwdCache.get(project)) return cwdCache.get(project);
  let cwd = '';
  const files = safeDir(projectDir)
    .filter((n) => n.endsWith('.jsonl'))
    .map((n) => path.join(projectDir, n))
    .sort((a, b) => mtime(b) - mtime(a));
  for (const file of files.slice(0, 3)) {
    try {
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(65536);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      const m = /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(buf.toString('utf8', 0, n));
      if (m) {
        cwd = JSON.parse(m[1]);
        break;
      }
    } catch {
      // try the next transcript
    }
  }
  cwdCache.set(project, cwd);
  return cwd;
}

function projectBelongsHere(root, project, folders) {
  const name = fold(project);
  for (const folder of folders) {
    const s = fold(sanitize(folder));
    if (name === s) return true;
    // A session started in a subfolder ("repo-src") or a truncated long path: the sanitized prefix
    // matches but is ambiguous ("repo" vs "repo-old"), so confirm with the recorded cwd.
    const prefix = s.length > MAX_SANITIZED ? s.slice(0, MAX_SANITIZED) : s + '-';
    if (name.startsWith(prefix)) {
      const cwd = projectCwd(path.join(root, project), project);
      if (cwd && isInside(cwd, folder)) return true;
    }
  }
  return false;
}

function scopeLabel() {
  if (cfg().get('scope', 'workspace') === 'all') return 'all projects';
  const folders = workspaceFolderPaths();
  if (folders.length === 0) return 'all projects (no folder open)';
  return folders.map((f) => path.basename(f)).join(', ');
}

function mtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

function sessionDirs() {
  const root = path.join(claudeDir(), 'projects');
  const folders = workspaceFolderPaths();
  // "all" restores the machine-wide view; a window with no folder open also watches everything.
  const scoped = cfg().get('scope', 'workspace') !== 'all' && folders.length > 0;
  const out = [];
  for (const project of safeDir(root)) {
    if (scoped && !projectBelongsHere(root, project, folders)) continue;
    const projectDir = path.join(root, project);
    for (const session of safeDir(projectDir)) {
      const sub = path.join(projectDir, session, 'subagents');
      if (fs.existsSync(sub)) out.push({ project, projectDir, session, sub });
    }
  }
  return out;
}

// ---------------------------------------------------------------- plain-language helpers

function ago(ms) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return `${h} hour${h > 1 ? 's' : ''} ago`;
}

function duration(ms) {
  return ago(Date.now() - ms).replace(' ago', '').replace('just now', 'under a minute');
}

function clock(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

// "review-changes" -> "Review changes"; text that already reads as words is kept.
function humanize(s) {
  let t = String(s || '').trim();
  if (!t) return '';
  // Only identifiers such as "review-changes" or "fixTests" are reworded; "Double-check" stays.
  if (/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(t)) t = t.replace(/[-_]+/g, ' ');
  else if (/^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(t)) t = t.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// "verify:src/app.ts" -> "Verify: src/app.ts"
function taskName(label) {
  const t = String(label || 'Task').replace(/^([a-z][\w-]*):\s*/i, (m, a) => `${humanize(a)}: `);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function trunc(s, n) {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// A segmented bar for the status bar and hovers: ▰▰▰▱▱▱
function bar(done, total, width) {
  const filled = total > 0 ? Math.min(width, Math.round((done / total) * width)) : 0;
  return '▰'.repeat(filled) + '▱'.repeat(width - filled);
}

function pctOf(done, total) {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

// Escapes text for VS Code markdown, including "$(" so names never turn into icons.
function md(s) {
  return String(s).replace(/[\\`*_{}[\]()#+\-.!|<>$~]/g, '\\$&');
}

function html(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------------------------------------------------------------- workflow names

// Reads at most `max` bytes from the end of a file (transcripts can be large).
function readTail(file, max) {
  try {
    const size = fs.statSync(file).size;
    const len = Math.min(size, max);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    return buf.toString('utf8');
  } catch {
    return '';
  }
}

// Text copied out of a JSON transcript line still carries JSON escapes.
function unescapeJson(s) {
  return s.replace(/\\r\\n|\\n/g, '\n').replace(/\\t/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

// Index of the bracket that closes the one at `open`, skipping quoted strings.
function closeOf(text, open) {
  let depth = 0;
  let quote = null;
  for (let k = open; k < text.length && k < open + 40000; k++) {
    const c = text[k];
    if (quote) {
      if (c === '\\') k++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return k;
    }
  }
  return -1;
}

function strField(key, src) {
  const m = new RegExp(`\\b${key}\\s*:\\s*(['"\`])((?:\\\\.|(?!\\1)[\\s\\S])*?)\\1`).exec(src);
  return m ? m[2].replace(/\\(.)/g, '$1').trim() : '';
}

// Pulls { name, description, phases } out of a workflow script's `export const meta = {...}`.
function readMeta(text, from) {
  const re = /export\s+const\s+meta\s*=\s*\{/g;
  let m;
  let last = null;
  while ((m = re.exec(text))) {
    if (from === 'last' || !last) last = m;
    if (from !== 'last') break;
  }
  if (!last) return null;
  const open = text.indexOf('{', last.index);
  const close = closeOf(text, open);
  if (close < 0) return null;
  let block = text.slice(open, close + 1);
  const phases = [];
  const p = /\bphases\s*:\s*\[/.exec(block);
  if (p) {
    const pOpen = p.index + p[0].length - 1;
    const pClose = closeOf(block, pOpen);
    if (pClose > 0) {
      const list = block.slice(pOpen, pClose + 1);
      const t = /\btitle\s*:\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g;
      let tm;
      while ((tm = t.exec(list))) phases.push(tm[2].replace(/\\(.)/g, '$1').trim());
      block = block.slice(0, p.index) + block.slice(pClose + 1);
    }
  }
  const name = strField('name', block);
  return name ? { name, description: strField('description', block), phases } : null;
}

function metaFromFile(file) {
  return readMeta(readTail(file, 2 * 1024 * 1024));
}

const SCRIPT_PATH = /(?:[A-Za-z]:\\|\/)[^"'<>|\r\n*?]*?\.m?js\b/g;
const runInfoCache = new Map(); // run id -> { info, tries, at }

// Works out a plain name for a workflow run. Looks, in order, at: a script saved in the run folder,
// the script path recorded next to the run id in the session transcript, the workflow script in the
// transcript itself, and finally the session's title.
function runInfo(j) {
  const hit = runInfoCache.get(j.run);
  if (hit && (hit.info.name || hit.tries >= 5 || Date.now() - hit.at < 60000)) return hit.info;
  const info = { name: '', description: '', phases: [], sessionTitle: '' };
  const take = (m) => m && m.name && Object.assign(info, m);

  const runDir = path.dirname(j.file);
  for (const n of safeDir(runDir)) {
    if (info.name) break;
    if (/\.(m?js|json)$/i.test(n) && !/^agent-/.test(n) && n !== 'journal.jsonl') take(metaFromFile(path.join(runDir, n)));
  }

  const text = readTail(path.join(j.projectDir, `${j.session}.jsonl`), 40 * 1024 * 1024);
  if (text) {
    const at = text.indexOf(j.run);
    if (!info.name && at >= 0) {
      const near = unescapeJson(text.slice(Math.max(0, at - 6000), at + 6000));
      for (const p of near.match(SCRIPT_PATH) || []) {
        if (info.name) break;
        if (fs.existsSync(p)) take(metaFromFile(p));
      }
    }
    if (!info.name && at >= 0) take(readMeta(unescapeJson(text.slice(Math.max(0, at - 400000), at)), 'last'));
    // Session titles Claude Code writes into the transcript.
    const titles = [
      ...text.matchAll(/"type"\s*:\s*"(?:summary|ai-title|custom-title)"[^\n]*?"(?:summary|aiTitle|customTitle|title)"\s*:\s*("(?:[^"\\]|\\.){3,200}")/g),
    ];
    if (titles.length) {
      try {
        info.sessionTitle = JSON.parse(titles[titles.length - 1][1]).trim();
      } catch {
        // keep going without a title
      }
    }
  }
  runInfoCache.set(j.run, { info, tries: ((hit && hit.tries) || 0) + 1, at: Date.now() });
  return info;
}

// ---------------------------------------------------------------- workflows

function expectedFile() {
  return path.join(claudeDir(), 'workflow-expected.json');
}

function readExpected() {
  try {
    // Windows PowerShell 5.1 writes UTF-8 with a byte order mark, which JSON.parse rejects.
    return JSON.parse(fs.readFileSync(expectedFile(), 'utf8').replace(/^﻿/, ''));
  } catch {
    return {};
  }
}

// Every workflow journal in this window's projects. A run id that appears in more than one session
// (for example after a resume) keeps its most recently written journal.
function allJournals() {
  const byRun = new Map();
  for (const s of sessionDirs()) {
    const wfRoot = path.join(s.sub, 'workflows');
    for (const run of safeDir(wfRoot)) {
      const file = path.join(wfRoot, run, 'journal.jsonl');
      const m = mtime(file);
      if (!m) continue;
      const prev = byRun.get(run);
      if (!prev || m > prev.mtime) byRun.set(run, { file, run, mtime: m, projectDir: s.projectDir, session: s.session });
    }
  }
  return [...byRun.values()];
}

// ---------------------------------------------------------------- why a task had a problem

// The first sentence of a message, short enough for a tooltip.
function firstSentence(text) {
  const s = String(text).replace(/\s+/g, ' ').trim();
  const m = s.match(/^.{12,}?[.!?](?=\s|$)/);
  const one = m ? m[0] : s;
  return one.length > 180 ? `${one.slice(0, 177).trimEnd()}…` : one;
}

const LIMIT = /usage limit|rate limit|limit reached|out of (extra )?usage/i;

// A task that errored ("failed" in the journal): the error Claude Code saved, in plain words.
function failReason(e) {
  const raw = [e.error, e.message, e.reason].map((v) => (v && typeof v === 'object' ? v.message : v)).find((v) => typeof v === 'string' && v.trim());
  if (raw && LIMIT.test(raw)) return 'Claude hit its usage limit before this task finished.';
  return raw ? firstSentence(raw) : 'It stopped with an error before handing back an answer.';
}

// Answers that start like this mean the helper tried and could not do the task. Only the start
// counts: a normal answer often says "I could not confirm X" somewhere in the middle.
const COULD_NOT = new RegExp(
  '^(?:sorry[,.!]?\\s*|unfortunately,?\\s*)?(?:' +
    "i\\s+(?:couldn['’]?t|could not|can['’]?t|cannot|was(?:n['’]?t| not) able|wasn['’]?t able|am (?:not |un)able|was unable|do(?:n['’]?t| not) have (?:access|permission)|have no access|failed to)" +
    '|unable to|could not|couldn[\'’]?t|cannot (?:access|find|open|read|complete)|no access to|access denied|permission denied|(?:error|failed|failure)\\s*:)',
  'i',
);
// "I couldn't find any bugs" is good news, not a task that could not be done.
const FOUND_NOTHING = /^(?:i\s+)?(?:couldn['’]?t|could not|cannot|can['’]?t|did not|didn['’]?t)\s+(?:find|spot|see|detect)\s+(?:any|no)\s+(?:\w+\s+){0,2}(?:bugs?|issues?|problems?|errors?|regressions?|vulnerabilit\w*|mistakes?|typos?|differences?|changes?)\b/i;
const BAD_STATUS = /^(failed|failure|error|errored|blocked|incomplete|unable|cannot_complete|could_not_complete|not_done|aborted)$/i;

// A task that handed back an answer: why it could not do the task, or '' when nothing says so.
function couldNot(result) {
  if (result === undefined || result === null) return 'It handed back an empty answer.';
  if (typeof result === 'string') {
    const s = result.trim();
    if (!s) return 'It handed back an empty answer.';
    if (s.length < 400 && LIMIT.test(s)) return 'Claude hit its usage limit before this task finished.';
    return COULD_NOT.test(s) && !FOUND_NOTHING.test(s) ? firstSentence(s) : '';
  }
  if (typeof result !== 'object') return '';
  if (Array.isArray(result) ? false : Object.keys(result).length === 0) return 'It handed back an empty answer.';
  if (Array.isArray(result)) return '';
  // Only fields that describe the task itself, never the findings inside it.
  const text = (v) => (typeof v === 'string' && v.trim() ? v : '');
  const said = text(result.reason) || text(result.message) || text(result.summary) || text(result.notes) || text(result.explanation);
  const err = result.error && typeof result.error === 'object' ? text(result.error.message) : text(result.error);
  if (err) return LIMIT.test(err) ? 'Claude hit its usage limit before this task finished.' : firstSentence(err);
  const status = [result.status, result.state, result.outcome].find((v) => typeof v === 'string');
  if ((status && BAD_STATUS.test(status.trim())) || result.success === false || result.ok === false || result.completed === false) {
    return said ? firstSentence(said) : `It reported that it could not finish${status ? ` (${status})` : ''}.`;
  }
  for (const v of [result.summary, result.message, result.result, result.answer]) {
    if (typeof v === 'string' && COULD_NOT.test(v.trim()) && !FOUND_NOTHING.test(v.trim())) return firstSentence(v);
  }
  return '';
}

const journalCache = new Map(); // file -> { mtime, agents, name, started }

function parseJournal(j) {
  const hit = journalCache.get(j.file);
  if (hit && hit.mtime === j.mtime) return hit;
  // One entry per agent call (journal "key"). When a run is resumed, an unfinished call starts again
  // under a new agent id with the same key; the newest attempt replaces the old one.
  const byKey = new Map();
  const keyOf = new Map();
  let name = '';
  let started = 0;
  let order = 0;
  for (const line of fs.readFileSync(j.file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!name) name = e.workflowName || e.workflow || (e.meta && e.meta.name) || '';
    if (!started) {
      const t = Date.parse(e.ts || e.timestamp || e.time || '');
      if (t) started = t;
    }
    if (e.type === 'started') {
      const key = e.key || e.agentId;
      keyOf.set(e.agentId, key);
      const at = Date.parse(e.ts || e.timestamp || e.time || '') || 0;
      byKey.set(key, { agentId: e.agentId, label: e.label || 'agent', phase: e.phase || '', state: 'running', order: order++, at });
    }
    if (e.type === 'result' || e.type === 'failed') {
      const entry = byKey.get(keyOf.get(e.agentId) || e.key || e.agentId);
      if (entry && entry.agentId === e.agentId) {
        // A helper that answered "I couldn't…" handed back a result, but the task was not done.
        const why = e.type === 'failed' ? failReason(e) : couldNot(e.result);
        entry.state = why ? 'failed' : 'done';
        entry.why = why;
      }
    }
  }
  if (!started) {
    try {
      const st = fs.statSync(j.file);
      started = st.birthtimeMs || st.ctimeMs;
    } catch {
      started = j.mtime;
    }
  }
  const parsed = { mtime: j.mtime, agents: [...byKey.values()], name: typeof name === 'string' ? name : '', started };
  journalCache.set(j.file, parsed);
  return parsed;
}

// Groups tasks into the workflow's steps, in script order when the script's steps are known.
function stepsOf(agents, phases) {
  const order = phases.slice();
  for (const a of agents) if (a.phase && !order.includes(a.phase)) order.push(a.phase);
  return order.map((title, i) => {
    const as = agents.filter((a) => a.phase === title);
    const done = as.filter((a) => a.state === 'done' || a.state === 'failed').length;
    let state = 'todo';
    if (as.some((a) => a.state === 'running')) state = 'active';
    else if (as.some((a) => a.state === 'stalled')) state = 'stalled';
    else if (as.some((a) => a.state === 'failed')) state = 'problem';
    else if (as.length > 0) state = 'done';
    return { title: humanize(title), n: i + 1, total: as.length, done, state };
  });
}

function birth(file) {
  try {
    const st = fs.statSync(file);
    return st.birthtimeMs || st.ctimeMs;
  } catch {
    return 0;
  }
}

// A resumed task normally keeps its journal key, so its new attempt replaces the old one above.
// If its instructions were edited before the resume, it gets a new key and the old, unfinished
// attempt would show next to the new one. Hide an attempt when a later attempt with the same name
// and step exists, the earlier one never finished, and its log stopped before the later one began.
// Tasks that really run side by side keep writing after each other's start, so they all stay.
function dropSuperseded(list, runDir) {
  const log = (a) => path.join(runDir, `agent-${a.agentId}.jsonl`);
  return list.filter((a) => {
    if (a.state === 'done' || a.state === 'failed') return true;
    const last = mtime(log(a));
    return !list.some((b) => {
      if (b === a || b.order < a.order || b.label !== a.label || b.phase !== a.phase) return false;
      const start = b.at || birth(log(b));
      if (!start) return last === 0; // can't tell when the later one began: hide only an attempt that never wrote anything
      return last <= start + 1000;
    });
  });
}

function readRunFrom(j) {
  const parsed = parseJournal(j);
  const info = runInfo(j);
  // Copy so the checks below never change the cached journal state.
  const runDir = path.dirname(j.file);
  const list = dropSuperseded(parsed.agents.map((a) => ({ ...a })), runDir);
  // A workflow task whose log has not moved for a long time was likely cut off.
  const stallMin = cfg().get('stalledAfterMinutes', 30);
  for (const a of list) {
    if (a.state !== 'running') continue;
    const m = mtime(path.join(runDir, `agent-${a.agentId}.jsonl`)) || j.mtime;
    a.last = m;
    if ((Date.now() - m) / 60000 > stallMin) a.state = 'stalled';
  }
  const failed = list.filter((a) => a.state === 'failed').length;
  const done = list.filter((a) => a.state === 'done' || a.state === 'failed').length;
  const ok = done - failed; // what the progress bar shows: tasks that finished without a problem
  const running = list.filter((a) => a.state === 'running');
  const stalled = list.filter((a) => a.state === 'stalled');
  const expected = readExpected()[j.run];
  const total = typeof expected === 'number' ? Math.max(expected, list.length) : list.length;
  const lastActivity = Math.max(j.mtime, ...list.map((a) => a.last || 0));

  const steps = stepsOf(list, info.phases);
  const current =
    steps.find((s) => s.state === 'active') ||
    steps.find((s) => s.state === 'stalled') ||
    [...steps].reverse().find((s) => s.total > 0) ||
    null;
  const metaName = info.name || parsed.name;
  // `label` fits the status bar; `fullLabel` adds the start time when the name is borrowed from the chat.
  let label;
  let fullLabel;
  if (metaName) label = fullLabel = humanize(metaName);
  else if (info.sessionTitle) {
    label = info.sessionTitle;
    fullLabel = `${info.sessionTitle} (started ${clock(parsed.started)})`;
  } else label = fullLabel = `Job from ${clock(parsed.started)}`;

  return {
    run: j.run,
    label,
    fullLabel,
    description: info.description,
    started: parsed.started,
    mtime: lastActivity,
    agents: list,
    done,
    ok,
    running,
    stalled,
    failed,
    total,
    steps,
    current,
    stepCount: info.phases.length || steps.length,
    stepsKnown: info.phases.length > 0,
  };
}

// ---------------------------------------------------------------- what the user has dealt with
// "Mark as checked" and "Dismiss" are saved in ~/.claude/workflow-progress-state.json as
// { checked: { runId: when }, dismissed: { runId: when } }. A click only counts for the workflow as
// it was then: if the workflow does anything new afterwards (for example it is resumed), it shows again.

function stateFile() {
  return path.join(claudeDir(), 'workflow-progress-state.json');
}

function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8').replace(/^﻿/, ''));
    return { checked: s.checked || {}, dismissed: s.dismissed || {} };
  } catch {
    return { checked: {}, dismissed: {} };
  }
}

function writeState(st) {
  const old = Date.now() - 60 * 86400000; // forget clicks older than 60 days
  for (const map of [st.checked, st.dismissed]) for (const k of Object.keys(map)) if (!(map[k] > old)) delete map[k];
  fs.writeFileSync(stateFile(), JSON.stringify(st, null, 2) + '\n');
}

function marked(map, r) {
  return typeof map[r.run] === 'number' && map[r.run] >= r.mtime;
}

function idleMin(r) {
  return (Date.now() - r.mtime) / 60000;
}

// Which sidebar group a workflow belongs in: 'help', 'running', 'finished', 'checked', or '' when dismissed.
function groupOf(r, st) {
  if (marked(st.dismissed, r)) return '';
  if (r.running.length > 0) return 'running';
  if (kindOf(r) === 'finished') return marked(st.checked, r) ? 'checked' : 'finished';
  return 'help';
}

// Workflows that need you, or that you haven't checked, stay for keepDays; checked ones for hideAfterMinutes.
function expired(r, g) {
  if (g === 'running') return false;
  if (g === 'checked') return idleMin(r) > cfg().get('hideAfterMinutes', 120);
  const days = cfg().get('keepDays', 7);
  return days > 0 && idleMin(r) > days * 1440;
}

// Every workflow for the sidebar in this window: running ones first, then the rest by last activity.
function readRuns() {
  const st = readState();
  const runs = allJournals()
    .map(readRunFrom)
    .filter((r) => {
      r.group = groupOf(r, st);
      return r.group && !expired(r, r.group);
    });
  runs.sort((a, b) => (b.running.length > 0) - (a.running.length > 0) || b.mtime - a.mtime);
  return runs;
}

// The status bar only shows what is happening now: running workflows, and ones that stopped within
// hideAfterMinutes (with 0, only the newest one that stopped). Older ones wait in the sidebar.
function statusRuns(runs) {
  const hideAfter = cfg().get('hideAfterMinutes', 120);
  if (hideAfter > 0) return runs.filter((r) => r.running.length > 0 || idleMin(r) <= hideAfter);
  const active = runs.filter((r) => r.running.length > 0);
  const newestIdle = runs.find((r) => r.running.length === 0);
  return newestIdle ? [...active, newestIdle] : active;
}

function waitingCount() {
  return lastRuns.filter((r) => r.group === 'help' || r.group === 'finished').length;
}

// ---------------------------------------------------------------- background helpers
// Claude Code's agent-*.meta.json has no "finished" flag, so whether a helper ended is read from the
// session transcript that started it (meta.toolUseId):
//   * a foreground helper's Agent call gets a tool_result whose toolUseResult.status is "completed";
//   * a background helper's call returns "async_launched" at once, and a <task-notification> with the
//     same <tool-use-id> and a <status> arrives when it stops.
// Transcripts can be tens of MB, so each is read once and then only from where the last read stopped.

const endCache = new Map(); // transcript file -> { size, offset, ends: Map(toolUseId -> { state, at }) }
const END_STATE = { completed: 'done', failed: 'failed', killed: 'failed', error: 'failed', stopped: 'failed' };
const NOTIFY = /<tool-use-id>(toolu_[A-Za-z0-9_-]+)<\/tool-use-id>[\s\S]*?<status>([a-z_]+)<\/status>/g;

function noteEnd(ends, id, state, at) {
  const prev = ends.get(id);
  if (!prev || at >= prev.at) ends.set(id, { state, at });
}

function scanLine(line, ends) {
  if (!line.includes('tool_use_id') && !line.includes('task-notification')) return;
  let e;
  try {
    e = JSON.parse(line);
  } catch {
    return;
  }
  const at = Date.parse(e.timestamp || '') || 0;
  const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
  for (const c of content) {
    if (!c || c.type !== 'tool_result' || !c.tool_use_id) continue;
    const status = e.toolUseResult && typeof e.toolUseResult === 'object' ? e.toolUseResult.status : '';
    if (status === 'async_launched') continue; // a background helper only just started
    if (status && !END_STATE[status]) continue; // something other than an Agent result
    noteEnd(ends, c.tool_use_id, c.is_error || END_STATE[status] === 'failed' ? 'failed' : 'done', at);
  }
  if (line.includes('task-notification')) {
    for (const m of line.matchAll(NOTIFY)) if (END_STATE[m[2]]) noteEnd(ends, m[1], END_STATE[m[2]], at);
  }
}

function helperEnds(transcript) {
  let size = 0;
  try {
    size = fs.statSync(transcript).size;
  } catch {
    return new Map();
  }
  let c = endCache.get(transcript);
  if (!c || size < c.size) c = { size: 0, offset: 0, ends: new Map() }; // new or rewritten file
  if (size > c.offset) {
    try {
      const fd = fs.openSync(transcript, 'r');
      const buf = Buffer.alloc(size - c.offset);
      fs.readSync(fd, buf, 0, buf.length, c.offset);
      fs.closeSync(fd);
      // Only whole lines: a line still being written is read next time.
      const end = buf.lastIndexOf(0x0a);
      if (end >= 0) {
        for (const line of buf.toString('utf8', 0, end).split('\n')) scanLine(line, c.ends);
        c.offset += end + 1;
      }
    } catch {
      // keep what was read so far
    }
  }
  c.size = size;
  endCache.set(transcript, c);
  return c.ends;
}

// When a helper's transcript last got a new entry: the newest "timestamp" in its last few KB, or 0 when
// it has none yet. A file's modified time alone can be newer than its content (copied, synced or
// touched later), so it is only the fallback.
const activityCache = new Map(); // file -> { key, at }
const TIMESTAMP = /"timestamp"\s*:\s*"([^"]+)"/g;

function lastActivity(file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return 0;
  }
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = activityCache.get(file);
  if (hit && hit.key === key) return hit.at;
  let at = 0;
  for (const m of readTail(file, 16384).matchAll(TIMESTAMP)) at = Math.max(at, Date.parse(m[1]) || 0);
  activityCache.set(file, { key, at });
  return at;
}

// How a helper ended, or '' while it has not. A helper that wrote again after its last end notice
// was sent a new message and is working again.
function helperEnd(meta, s, last) {
  if (meta.finished === true) return 'done';
  if (!meta.toolUseId) return '';
  const end = helperEnds(path.join(s.projectDir, `${s.session}.jsonl`)).get(meta.toolUseId);
  if (!end) return '';
  return !end.at || last <= end.at + 10000 ? end.state : '';
}

function readSingleAgents() {
  const windowMin = cfg().get('agentBatchWindowMinutes', 180);
  const stallMin = cfg().get('stalledAfterMinutes', 30);
  const now = Date.now();
  const agents = [];
  for (const s of sessionDirs()) {
    for (const name of safeDir(s.sub)) {
      if (!name.startsWith('agent-') || !name.endsWith('.meta.json')) continue;
      const metaFile = path.join(s.sub, name);
      const transcript = metaFile.replace(/\.meta\.json$/, '.jsonl');
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      } catch {
        continue;
      }
      const last = lastActivity(transcript) || Math.max(mtime(metaFile), mtime(transcript));
      const idleMin = (now - last) / 60000;
      // Quiet longer than both limits: it can't be running or in the current batch, so skip the lookup.
      if (idleMin > windowMin && idleMin > stallMin) continue;
      let state = helperEnd(meta, s, last) || 'running';
      if (state === 'running' && idleMin > stallMin) state = 'stalled';
      agents.push({ label: meta.description || humanize(meta.agentType) || 'Helper', type: meta.agentType || '', state, last });
    }
  }
  // The current batch: everything still running, plus helpers active within the window.
  const batch = agents.filter((a) => a.state === 'running' || (now - a.last) / 60000 <= windowMin);
  if (batch.length === 0) return null;
  batch.sort((a, b) => b.last - a.last);
  // Like workflows: `done` counts every helper that ended, `ok` only those that ended without a problem.
  const failed = batch.filter((a) => a.state === 'failed').length;
  const done = batch.filter((a) => a.state === 'done').length + failed;
  const running = batch.filter((a) => a.state === 'running');
  const stalled = batch.filter((a) => a.state === 'stalled');
  return { agents: batch, done, ok: done - failed, running, stalled, failed, total: batch.length, mtime: batch[0].last };
}

// ---------------------------------------------------------------- wording

function activeNow(r) {
  const activeMin = cfg().get('activeWithinMinutes', 1);
  return r.running.some((a) => (Date.now() - (a.last || r.mtime)) / 60000 <= activeMin);
}

// One word for the overall state, used for icons, colors and the panel.
function kindOf(r) {
  if (r.running.length > 0) return activeNow(r) ? 'working' : 'quiet';
  if (r.failed > 0) return 'problem';
  if (r.stalled.length > 0) return 'stuck';
  return r.done >= r.total ? 'finished' : 'stopped';
}

const KIND = {
  working: { icon: '$(sync~spin)', text: 'Working on it' },
  quiet: { icon: '$(watch)', text: 'Still working' },
  problem: { icon: '$(warning)', text: 'Stopped with a problem' },
  stuck: { icon: '$(clock)', text: 'Not responding' },
  finished: { icon: '$(pass-filled)', text: 'Finished' },
  stopped: { icon: '$(debug-pause)', text: 'Stopped before finishing' },
};

function statusLine(r) {
  const k = kindOf(r);
  const stallMin = cfg().get('stalledAfterMinutes', 30);
  if (k === 'quiet') return `Still working: no new output for ${duration(r.mtime)}, probably running something long`;
  if (k === 'stuck') return `Not responding: ${plural(r.stalled.length, 'task')} with no updates for over ${stallMin} min`;
  if (k === 'problem') return `Stopped with a problem: ${plural(r.failed, 'task')} could not be done`;
  return KIND[k].text;
}

function stepText(r, short) {
  const s = r.current;
  if (!s) return '';
  if (short) return r.stepsKnown ? `step ${s.n}/${r.stepCount}` : `step ${s.n}`;
  return `Step ${s.n}${r.stepsKnown ? ` of ${r.stepCount}` : ''}: ${s.title}`;
}

const STEP_ICON = { done: '$(pass-filled)', active: '$(sync~spin)', stalled: '$(clock)', problem: '$(error)', todo: '$(circle-large-outline)' };
const TASK_ICON = { running: '$(sync~spin)', done: '$(pass-filled)', failed: '$(error)', stalled: '$(clock)' };
const TASK_WORD = { running: 'Working', done: 'Done', failed: 'Problem', stalled: 'Not responding' };

function doneText(r, noun) {
  const base = `${r.ok} of ${plural(r.total, noun)} done`;
  return r.failed ? `${base}, ${r.failed} had a problem` : base;
}

const RESUME_TIP = 'Ask Claude to resume the workflow: it reruns tasks that were cut off and asks you what to do about ones it could not do.';

function problems(r) {
  return r.agents.filter((a) => a.state === 'failed');
}

function listNames(items, max) {
  const names = items.slice(0, max).map((a) => taskName(a.label));
  return items.length > max ? `${names.join(', ')} and ${items.length - max} more` : names.join(', ');
}

// ---------------------------------------------------------------- status bar

function runTooltip(r, count) {
  const t = new vscode.MarkdownString('', true);
  t.appendMarkdown(`**${md(r.fullLabel)}**\n\n`);
  if (r.description) t.appendMarkdown(`_${md(r.description)}_\n\n`);
  t.appendMarkdown(`${KIND[kindOf(r)].icon} ${md(statusLine(r))}\n\n`);
  t.appendMarkdown(`${bar(r.ok, r.total, 20)}  **${pctOf(r.ok, r.total)}%** · ${md(doneText(r, 'task'))}\n\n`);
  if (r.steps.length > 1 || r.stepsKnown) {
    t.appendMarkdown('---\n\n');
    for (const s of r.steps) {
      const count = s.total === 0 ? 'not started yet' : `${s.done} of ${s.total} done`;
      const now = s === r.current && s.state === 'active' ? ' **← now**' : '';
      t.appendMarkdown(`${STEP_ICON[s.state]} Step ${s.n}: ${md(s.title)}, ${count}${now}\n\n`);
    }
    t.appendMarkdown('---\n\n');
  }
  if (r.running.length) t.appendMarkdown(`Working on now: ${md(listNames(r.running, 4))}\n\n`);
  if (r.stalled.length) t.appendMarkdown(`Not responding: ${md(listNames(r.stalled, 4))}\n\n`);
  if (r.failed) {
    const ps = problems(r);
    for (const a of ps.slice(0, 4)) t.appendMarkdown(`$(error) **${md(taskName(a.label))}:** ${md(a.why || 'It stopped before finishing.')}\n\n`);
    if (ps.length > 4) t.appendMarkdown(`and ${ps.length - 4} more with a problem\n\n`);
    t.appendMarkdown(`${md(RESUME_TIP)}\n\n`);
  }
  t.appendMarkdown(`Started ${md(clock(r.started))} · last update ${md(ago(r.mtime))}`);
  if (count > 1) t.appendMarkdown(` · ${count} workflows in this window`);
  t.appendMarkdown(`\n\nClick to open the progress panel.`);
  return t;
}

// One status bar item for all workflows (default), or one item each with statusBarLayout "separate".
function renderWorkflows(runs) {
  if (cfg().get('statusBarLayout', 'combined') === 'separate') {
    renderSeparate(runs);
    return;
  }
  for (let i = 1; i < wfItems.length; i++) wfItems[i].hide();
  if (runs.length === 0) {
    if (wfItems[0]) wfItems[0].hide();
    return;
  }
  const item = wfItem(0);
  if (runs.length === 1) {
    const r = runs[0];
    const stage = cfg().get('showStageInStatusBar', true) && r.current ? ` · ${trunc(stepText(r, false), 32)}` : '';
    item.text = `${KIND[kindOf(r)].icon} ${trunc(r.label, 34)}  ${bar(r.ok, r.total, 10)} ${pctOf(r.ok, r.total)}%${stage}`;
    item.tooltip = runTooltip(r, 1);
    item.command = { command: 'workflowProgress.showAgents', title: 'Open progress', arguments: [r.run] };
    item.backgroundColor = r.failed > 0 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    item.show();
    return;
  }
  const ok = runs.reduce((n, r) => n + r.ok, 0);
  const total = runs.reduce((n, r) => n + r.total, 0);
  const kinds = runs.map(kindOf);
  const busy = kinds.filter((k) => k === 'working' || k === 'quiet').length;
  const attention = kinds.filter((k) => k === 'problem' || k === 'stuck').length;
  const icon = kinds.includes('working') ? KIND.working.icon : busy ? KIND.quiet.icon : attention ? KIND.problem.icon : KIND.finished.icon;
  item.text = `${icon} ${runs.length} workflows  ${bar(ok, total, 8)} ${pctOf(ok, total)}%${busy ? ` · ${busy} working` : ''}${attention ? ` · ${attention} need${attention === 1 ? 's' : ''} attention` : ''}`;
  const t = new vscode.MarkdownString('', true);
  t.appendMarkdown(`**${runs.length} workflows in this project**\n\n`);
  for (const r of runs) {
    t.appendMarkdown(`${KIND[kindOf(r)].icon} **${md(r.label)}**  ${bar(r.ok, r.total, 10)} ${pctOf(r.ok, r.total)}%${r.current ? ` · ${md(stepText(r, false))}` : ''}\n\n`);
  }
  t.appendMarkdown('Click to pick one and see its progress.');
  item.tooltip = t;
  item.command = 'workflowProgress.pickWorkflow';
  item.backgroundColor = runs.some((r) => r.failed > 0) ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  item.show();
}

function renderSeparate(runs) {
  const max = Math.max(1, cfg().get('maxWorkflowItems', 4));
  const showStage = cfg().get('showStageInStatusBar', true);
  // When there are more workflows than slots, the last slot becomes a "+N more" item.
  const overflow = runs.length > max;
  const shown = overflow ? runs.slice(0, max - 1) : runs;
  const multi = runs.length > 1;
  shown.forEach((r, i) => {
    const item = wfItem(i);
    const name = trunc(r.label, multi ? 22 : 34);
    const stage = showStage && r.current ? ` · ${multi ? stepText(r, true) : trunc(stepText(r, false), 32)}` : '';
    item.text = `${KIND[kindOf(r)].icon} ${name}  ${bar(r.ok, r.total, multi ? 6 : 10)} ${pctOf(r.ok, r.total)}%${stage}`;
    item.tooltip = runTooltip(r, runs.length);
    item.command = { command: 'workflowProgress.showAgents', title: 'Open progress', arguments: [r.run] };
    item.backgroundColor = r.failed > 0 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    item.show();
  });
  let used = shown.length;
  if (overflow) {
    const rest = runs.slice(shown.length);
    const busy = rest.filter((r) => r.running.length > 0).length;
    const item = wfItem(used++);
    item.text = `$(layers) +${plural(rest.length, 'more workflow')}`;
    const t = new vscode.MarkdownString('', true);
    t.appendMarkdown(`**${plural(rest.length, 'more workflow')}** (${busy} working now)\n\n`);
    for (const r of rest) t.appendMarkdown(`${KIND[kindOf(r)].icon} ${md(r.fullLabel)}: ${pctOf(r.ok, r.total)}%${r.current ? `, ${md(stepText(r, false))}` : ''}\n\n`);
    t.appendMarkdown('Click to pick one.');
    item.tooltip = t;
    item.command = 'workflowProgress.pickWorkflow';
    item.backgroundColor = undefined;
    item.show();
  }
  for (let i = used; i < wfItems.length; i++) wfItems[i].hide();
}

// A vertical list of every workflow; picking one opens its progress.
async function pickWorkflow() {
  refresh();
  const items = lastRuns.map((r) => ({
    label: `${KIND[kindOf(r)].icon} ${r.fullLabel}`,
    description: `${bar(r.ok, r.total, 10)} ${pctOf(r.ok, r.total)}%`,
    detail: `${statusLine(r)}${r.current ? ` · ${stepText(r, false)}` : ''} · ${doneText(r, 'task')}`,
    target: r.run,
  }));
  if (lastAgents && !shouldHide(lastAgents)) {
    items.push({ label: `${KIND[kindOf(lastAgents)].icon} Background helpers`, description: `${bar(lastAgents.ok, lastAgents.total, 10)} ${lastAgents.ok}/${lastAgents.total}`, detail: statusLine(lastAgents), target: 'helpers' });
  }
  if (items.length === 0) {
    vscode.window.showInformationMessage('Nothing is running in this project right now.');
    return;
  }
  if (items.length > 1) items.push({ label: '$(list-flat) Show everything', description: '', detail: 'All workflows and helpers on one page', target: 'all' });
  const pick = await vscode.window.showQuickPick(items, { title: 'What Claude is working on', placeHolder: 'Pick a workflow to see its progress', matchOnDescription: false, matchOnDetail: true });
  if (pick) openPanel(pick.target);
}

function shouldHide(r) {
  const hideAfter = cfg().get('hideAfterMinutes', 120);
  return r.running.length === 0 && hideAfter > 0 && (Date.now() - r.mtime) / 60000 > hideAfter;
}

function renderAgents(r) {
  if (!r || shouldHide(r)) {
    agItem.hide();
    return;
  }
  agItem.text = `${KIND[kindOf(r)].icon} Helpers ${bar(r.ok, r.total, 5)} ${r.ok}/${r.total}`;
  const t = new vscode.MarkdownString('', true);
  t.appendMarkdown(`**Background helpers**\n\n_Extra AI helpers Claude started on its own, outside a workflow._\n\n`);
  t.appendMarkdown(`${KIND[kindOf(r)].icon} ${md(statusLine(r))}\n\n`);
  t.appendMarkdown(`${bar(r.ok, r.total, 20)}  ${md(doneText(r, 'helper'))}\n\n`);
  if (r.running.length) t.appendMarkdown(`Working on now: ${md(listNames(r.running, 4))}\n\n`);
  if (r.stalled.length) t.appendMarkdown(`Not responding: ${md(listNames(r.stalled, 4))}\n\n`);
  t.appendMarkdown(`Last update ${md(ago(r.mtime))}\n\nClick to open the progress panel.`);
  agItem.tooltip = t;
  agItem.show();
}

function refresh() {
  try {
    lastRuns = readRuns();
    renderWorkflows(statusRuns(lastRuns));
  } catch (err) {
    const item = wfItem(0);
    item.text = '$(warning) Workflow progress: could not read';
    item.tooltip = String(err && err.message ? err.message : err);
    item.command = undefined;
    item.show();
    for (let i = 1; i < wfItems.length; i++) wfItems[i].hide();
  }
  try {
    lastAgents = readSingleAgents();
    renderAgents(lastAgents);
  } catch (err) {
    agItem.text = '$(warning) Helpers: could not read';
    agItem.tooltip = String(err && err.message ? err.message : err);
    agItem.show();
  }
  updateViews();
}

// ---------------------------------------------------------------- progress panel and sidebar

const GLOSSARY = [
  ['Workflow', 'A bigger job Claude splits into many smaller tasks and works on at the same time, such as reviewing every file in a project.'],
  ['Step', 'Workflows run in steps. Each step finishes its tasks before the next one starts, for example "Review" and then "Double-check".'],
  ['Task', 'One small piece of the job, handled by its own AI helper.'],
  ['Background helper', 'An extra AI helper Claude started on its own to look something up or do a side job, outside a workflow.'],
  ['Still working', 'Claude is busy but has not written anything new for a minute or more. Long commands, such as installs or tests, often look like this.'],
  ['Not responding', 'A task has not changed for a long time. Claude may have been closed, or the usage limit was reached.'],
  ['Done', 'The task\'s helper finished and handed back its answer. Whether the answer is right is still yours to check.'],
  ['Needs your help', 'Workflows that stopped before they were done. Resume copies a message for you to paste into Claude Code, and Claude picks up where it left off, keeping the finished tasks. Dismiss hides one you no longer need.'],
  ['Finished: check the results', 'Claude says these are done. Look at what changed, then click Mark as checked. Until you do, they stay here (for up to 7 days).'],
  ['Stopped with a problem', 'A task could not be done: it hit an error or the usage limit, or its helper said it could not do it. The reason is shown next to the task. ' + RESUME_TIP],
];

let selected = null; // run id, 'helpers' or 'all': what the Claude Progress tab shows
let sidebarView = null;

function newNonce() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function taskRows(agents) {
  return agents
    .map((a) => {
      const why = a.state === 'failed' && a.why ? `<span class="twhy">${html(a.why)}</span>` : '';
      return `<li class="t ${a.state}"><span class="dot"></span><span class="tn">${html(taskName(a.label))}${why}</span><span class="tw">${TASK_WORD[a.state]}</span></li>`;
    })
    .join('');
}

// The tasks that had a problem and why, shown on the card so they are not hidden in the task list.
function problemNote(r) {
  const ps = problems(r);
  if (!ps.length) return '';
  const items = ps
    .slice(0, 6)
    .map((a) => `<li><b>${html(taskName(a.label))}:</b> ${html(a.why || 'It stopped before finishing.')}</li>`)
    .join('');
  const more = ps.length > 6 ? `<li>and ${ps.length - 6} more</li>` : '';
  return `<div class="note bad"><p>${html(plural(ps.length, 'task'))} could not be done:</p><ul class="why">${items}${more}</ul><p>${html(RESUME_TIP)}</p></div>`;
}

function runCard(r) {
  const k = kindOf(r);
  const pct = pctOf(r.ok, r.total);
  const steps = r.steps
    .map((s) => {
      const sp = pctOf(s.done, s.total);
      const count = s.total === 0 ? 'Not started' : `${s.done} of ${s.total}`;
      return `<li class="s ${s.state}"><span class="dot"></span><span class="sn">Step ${s.n}: ${html(s.title)}</span><span class="mini"><span style="width:${sp}%"></span></span><span class="sc">${count}</span></li>`;
    })
    .join('');
  return `<section class="card k-${k}" id="run-${html(r.run)}">
  <div class="top"><h2>${html(r.fullLabel)}</h2><span class="pill">${KIND[k].text}</span></div>
  ${r.description ? `<p class="desc">${html(r.description)}</p>` : ''}
  <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="fill" style="width:${pct}%"></div><span class="pct">${pct}%</span></div>
  <p class="meta">${html(doneText(r, 'task'))}${r.current ? ` · ${html(stepText(r, false))}` : ''} · started ${html(clock(r.started))} · last update ${html(ago(r.mtime))}</p>
  ${k === 'quiet' || k === 'stuck' ? `<p class="note">${html(statusLine(r))}.</p>` : ''}
  ${problemNote(r)}
  ${actions(r) ? `<div class="acts">${actions(r)}</div>` : ''}
  ${steps ? `<ol class="steps">${steps}</ol>` : ''}
  <details><summary>Show all ${plural(r.agents.length, 'task')}</summary><ul class="tasks">${taskRows(r.agents)}</ul></details>
</section>`;
}

function helpersCard(r) {
  const k = kindOf(r);
  const pct = pctOf(r.ok, r.total);
  return `<section class="card k-${k}" id="helpers">
  <div class="top"><h2>Background helpers</h2><span class="pill">${KIND[k].text}</span></div>
  <p class="desc">Extra AI helpers Claude started on its own, outside a workflow.</p>
  <div class="bar"><div class="fill" style="width:${pct}%"></div><span class="pct">${r.ok}/${r.total}</span></div>
  <p class="meta">${html(doneText(r, 'helper'))} · last update ${html(ago(r.mtime))}</p>
  <ul class="tasks open">${taskRows(r.agents)}</ul>
</section>`;
}

function helpersVisible() {
  return !!(lastAgents && !shouldHide(lastAgents));
}

// Keeps the selection pointing at something that still exists.
function currentSelection() {
  if (selected === 'all') return 'all';
  if (selected === 'helpers' && helpersVisible()) return 'helpers';
  if (selected && lastRuns.some((r) => r.run === selected)) return selected;
  if (lastRuns.length) return lastRuns[0].run;
  return helpersVisible() ? 'helpers' : 'all';
}

// A compact, clickable card used in the sidebar and in the panel's list.
function rowCard(target, name, k, ok, total, pctLabel, line1, line2, isSel) {
  const pct = pctOf(ok, total);
  return `<button class="row k-${k}${isSel ? ' sel' : ''}" data-target="${html(target)}" title="Show progress for ${html(name)}">
  <span class="rtop"><span class="dot"></span><span class="rn">${html(name)}</span><span class="pill">${KIND[k].text}</span></span>
  <span class="bar sm"><span class="fill" style="width:${pct}%"></span><span class="pct">${pctLabel}</span></span>
  ${line1 ? `<span class="rl">${html(line1)}</span>` : ''}<span class="rl muted">${html(line2)}</span>
</button>`;
}

function actButton(act, run, label, primary, tip) {
  return `<button class="act${primary ? ' primary' : ''}" data-act="${act}" data-run="${html(run)}" title="${html(tip)}">${label}</button>`;
}

// The buttons for a workflow, by group.
function actions(r) {
  if (r.group === 'help') {
    return (
      actButton('resume', r.run, 'Resume', true, 'Copies a message to paste into Claude Code, so Claude picks up where this workflow left off') +
      actButton('dismiss', r.run, 'Dismiss', false, 'Hide this workflow if you no longer need it')
    );
  }
  if (r.group === 'finished') return actButton('check', r.run, 'Mark as checked', true, 'You looked at the results and they are fine');
  if (r.group === 'checked') return actButton('uncheck', r.run, 'Undo', false, 'Move it back to "Finished: check the results"');
  return '';
}

function runRow(r, isSel) {
  const row = rowCard(r.run, r.label, kindOf(r), r.ok, r.total, `${pctOf(r.ok, r.total)}%`, r.current ? stepText(r, false) : '', `${doneText(r, 'task')} · ${ago(r.mtime)}`, isSel);
  const acts = actions(r);
  return `<div class="rowbox">${row}${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
}

function helpersRow(isSel) {
  const r = lastAgents;
  return rowCard('helpers', 'Background helpers', kindOf(r), r.ok, r.total, `${r.ok}/${r.total}`, '', `${doneText(r, 'helper')} · ${ago(r.mtime)}`, isSel);
}

const EMPTY = '<p class="empty">Nothing is running in this project right now. Progress shows up here as soon as Claude starts a workflow or a background helper.</p>';

const GROUPS = [
  ['help', 'Needs your help', 'These stopped before they were done. Resume picks up where they left off and keeps the finished tasks.'],
  ['running', 'Working now', ''],
  ['finished', 'Finished: check the results', 'Claude says these are done. Look at what changed, then mark them as checked.'],
  ['checked', 'Checked', ''],
];

// Workflows sorted into groups, with the background helpers in the group that fits them.
function board(sel) {
  const by = { help: [], running: [], finished: [], checked: [] };
  for (const r of lastRuns) by[r.group].push(runRow(r, r.run === sel));
  if (helpersVisible()) {
    const k = kindOf(lastAgents);
    by[lastAgents.running.length ? 'running' : k === 'problem' || k === 'stuck' ? 'help' : 'finished'].push(helpersRow(sel === 'helpers'));
  }
  return GROUPS.filter(([g]) => by[g].length)
    .map(([g, title, hint]) => {
      const list = `<div class="list">${by[g].join('')}</div>`;
      if (g === 'checked') return `<section class="grp g-checked" id="grp-checked"><details><summary class="gh">${title} <span class="gc">${by[g].length}</span></summary>${list}</details></section>`;
      return `<div class="grp g-${g}"><h3 class="gh">${title} <span class="gc">${by[g].length}</span></h3>${hint ? `<p class="ghint">${hint}</p>` : ''}${list}</div>`;
    })
    .join('');
}

function sidebarBody() {
  const sel = panel ? currentSelection() : null;
  const groups = board(sel);
  const all = lastRuns.length + (helpersVisible() ? 1 : 0) > 1 ? ' <button class="link" data-target="all">Show everything</button>' : '';
  return groups ? `${groups}<p class="hint">Click a workflow to see its full progress.${all}</p>` : EMPTY;
}

function panelBody() {
  const sel = currentSelection();
  const count = lastRuns.length + (helpersVisible() ? 1 : 0);
  let detail;
  if (count === 0) detail = EMPTY;
  else if (sel === 'all') detail = lastRuns.map(runCard).join('') + (helpersVisible() ? helpersCard(lastAgents) : '');
  else if (sel === 'helpers') detail = helpersCard(lastAgents);
  else detail = runCard(lastRuns.find((r) => r.run === sel));
  let picker = '';
  // The list of workflows appears here only when the sidebar is not already showing it.
  if (count > 1 && !(sidebarView && sidebarView.visible)) {
    picker = `<div class="pick"><div class="ph"><span>Pick one to see it below</span><button class="link" data-target="all">${sel === 'all' ? 'Showing everything' : 'Show everything'}</button></div>${board(sel)}</div>`;
  }
  const glossary = GLOSSARY.map(([w, d]) => `<dt>${w}</dt><dd>${d}</dd>`).join('');
  return `<header><h1>What Claude is working on</h1><p class="sub">Project: ${html(scopeLabel())} · updates on its own every few seconds</p></header>
${picker}${detail}
<details class="glossary"><summary>What do these words mean?</summary><dl>${glossary}</dl></details>`;
}

const BASE_CSS = `
:root { --ok: var(--vscode-testing-iconPassed, #3fb950); --run: #0078d4; --warn: var(--vscode-editorWarning-foreground, #d29922); --bad: var(--vscode-editorError-foreground, #f85149); --track: var(--vscode-editorWidget-border, rgba(128,128,128,.35)); --muted: var(--vscode-descriptionForeground, #888); --sel: var(--vscode-focusBorder, #0078d4); }
body { font-family: var(--vscode-font-family); font-size: 13px; color: var(--vscode-foreground); margin: 0; }
h1 { font-size: 18px; margin: 0 0 4px; } .sub { color: var(--muted); margin: 0 0 16px; }
.card { border: 1px solid var(--track); border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; background: var(--vscode-sideBar-background, transparent); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h2 { font-size: 15px; margin: 0; } .desc { color: var(--muted); margin: 4px 0 0; }
.pill { font-size: 11px; font-weight: 600; padding: 3px 10px; border-radius: 999px; white-space: nowrap; color: #fff; background: var(--run); }
.k-finished .pill { background: var(--ok); } .k-stopped .pill { background: var(--muted); } .k-stuck .pill { background: var(--warn); } .k-problem .pill { background: var(--bad); }
.bar { position: relative; display: block; height: 18px; border-radius: 9px; background: var(--track); overflow: hidden; margin: 12px 0 6px; }
.fill { display: block; height: 100%; border-radius: 9px; background: var(--run); transition: width .6s ease; }
.k-finished .fill { background: var(--ok); } .k-problem .fill { background: var(--bad); } .k-stuck .fill { background: var(--warn); } .k-stopped .fill { background: var(--muted); }
.k-working .fill { background-image: linear-gradient(45deg, rgba(255,255,255,.22) 25%, transparent 25%, transparent 50%, rgba(255,255,255,.22) 50%, rgba(255,255,255,.22) 75%, transparent 75%); background-size: 22px 22px; animation: stripes 1s linear infinite; }
@keyframes stripes { from { background-position: 22px 0; } to { background-position: 0 0; } }
.pct { position: absolute; right: 8px; top: 0; line-height: 18px; font-size: 11px; font-weight: 600; }
.meta { color: var(--muted); margin: 0 0 8px; } .note { margin: 6px 0 10px; padding: 8px 10px; border-radius: 6px; background: var(--vscode-inputValidation-warningBackground, rgba(210,153,34,.15)); }
.note.bad { background: var(--vscode-inputValidation-errorBackground, rgba(229,83,75,.15)); } .note p { margin: 0; } .note .why { margin: 4px 0 6px; padding-left: 18px; } .note .why li { margin: 2px 0; }
.twhy { display: block; color: var(--muted); font-size: 12px; margin-top: 1px; white-space: normal; } li.t.failed { align-items: flex-start; } li.t.failed .dot { margin-top: 4px; }
ol.steps, ul.tasks { list-style: none; padding: 0; margin: 8px 0 0; }
li.s, li.t { display: flex; align-items: center; gap: 10px; padding: 4px 0; }
.dot { width: 10px; height: 10px; border-radius: 50%; flex: none; border: 2px solid var(--track); box-sizing: border-box; }
li.done .dot { background: var(--ok); border-color: var(--ok); } li.active .dot, li.running .dot { background: var(--run); border-color: var(--run); animation: pulse 1.4s ease-in-out infinite; }
li.stalled .dot { background: var(--warn); border-color: var(--warn); } li.problem .dot, li.failed .dot { background: var(--bad); border-color: var(--bad); }
@keyframes pulse { 50% { opacity: .35; } }
.sn, .tn { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } li.s.active .sn { font-weight: 600; } li.s.todo .sn { color: var(--muted); }
.mini { width: 90px; height: 6px; border-radius: 3px; background: var(--track); overflow: hidden; flex: none; } .mini span { display: block; height: 100%; background: var(--ok); }
li.s.active .mini span { background: var(--run); } li.s.problem .mini span { background: var(--bad); } li.s.stalled .mini span { background: var(--warn); } .sc, .tw { color: var(--muted); font-size: 12px; min-width: 70px; text-align: right; }
details { margin-top: 10px; } summary { cursor: pointer; color: var(--vscode-textLink-foreground); }
.glossary { margin-top: 22px; } dl { margin: 10px 0 0; } dt { font-weight: 600; margin-top: 8px; } dd { margin: 2px 0 0; color: var(--muted); }
.empty { color: var(--muted); padding: 16px 0; }
.list { display: flex; flex-direction: column; gap: 8px; }
.row { display: block; width: 100%; text-align: left; font: inherit; color: inherit; cursor: pointer; border: 1px solid var(--track); border-radius: 8px; padding: 10px 12px; background: var(--vscode-sideBar-background, transparent); }
.row:hover { border-color: var(--muted); } .row:focus-visible { outline: 2px solid var(--sel); outline-offset: 1px; }
.row.sel { border-color: var(--sel); box-shadow: inset 3px 0 0 var(--sel); }
.rtop { display: flex; align-items: center; gap: 8px; } .rn { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row .pill { font-size: 10px; padding: 2px 8px; }
.row .dot { width: 9px; height: 9px; border: none; background: var(--run); }
.row.k-working .dot { animation: pulse 1.4s ease-in-out infinite; } .row.k-finished .dot { background: var(--ok); } .row.k-problem .dot { background: var(--bad); } .row.k-stuck .dot { background: var(--warn); } .row.k-stopped .dot { background: var(--muted); }
.bar.sm { height: 12px; margin: 8px 0 6px; } .bar.sm .pct { line-height: 12px; font-size: 10px; right: 6px; }
.rl { display: block; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .rl.muted { color: var(--muted); }
.hint { color: var(--muted); font-size: 12px; margin: 10px 2px 0; }
.pick { margin-bottom: 16px; } .ph { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 12px; margin-bottom: 8px; }
.grp { margin-bottom: 14px; } .gh { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 4px 2px 4px; }
.gc { display: inline-block; min-width: 16px; padding: 0 5px; border-radius: 8px; background: var(--track); color: var(--vscode-foreground); text-align: center; font-size: 10px; margin-left: 4px; }
.g-help .gh { color: var(--bad); } .g-finished .gh { color: var(--ok); } .g-running .gh { color: var(--run); }
.ghint { color: var(--muted); font-size: 12px; margin: 0 2px 8px; } .g-checked details { margin-top: 0; } .g-checked .row { opacity: .75; }
.acts { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 2px; }
.act { font: inherit; font-size: 12px; padding: 3px 12px; border-radius: 4px; cursor: pointer; border: 1px solid var(--track); background: var(--vscode-button-secondaryBackground, transparent); color: var(--vscode-button-secondaryForeground, var(--vscode-foreground)); }
.act.primary { background: var(--vscode-button-background, #0078d4); color: var(--vscode-button-foreground, #fff); border-color: transparent; }
.act:hover { filter: brightness(1.1); } .act:focus-visible { outline: 2px solid var(--sel); outline-offset: 1px; }
.link { background: none; border: none; padding: 0; font: inherit; color: var(--vscode-textLink-foreground); cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .k-working .fill, .dot { animation: none !important; } .fill { transition: none; } }
`;

// Shared page shell: the extension sends new HTML every few seconds and the page swaps it in,
// keeping open sections open. Clicking anything with data-target tells the extension.
function shellHtml(nonce, bodyCss, kind) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Claude Progress</title>
<style>${BASE_CSS}${bodyCss}</style></head><body><div id="root"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const root = document.getElementById('root');
const open = new Set();
const keyOf = (d) => (d.closest('section') || {}).id || 'glossary';
window.addEventListener('message', (e) => {
  const m = e.data || {};
  if (typeof m.html === 'string') {
    root.querySelectorAll('details').forEach((d) => (d.open ? open.add(keyOf(d)) : open.delete(keyOf(d))));
    root.innerHTML = m.html;
    root.querySelectorAll('details').forEach((d) => { if (open.has(keyOf(d))) d.open = true; });
  }
});
root.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) {
    vscode.postMessage({ act: act.getAttribute('data-act'), run: act.getAttribute('data-run') });
    return;
  }
  const el = e.target.closest('[data-target]');
  if (el) vscode.postMessage({ ${kind}: el.getAttribute('data-target') });
});
vscode.postMessage({ ready: true });
</script></body></html>`;
}

function updateViews() {
  if (panel) panel.webview.postMessage({ html: panelBody() });
  if (sidebarView) {
    sidebarView.webview.postMessage({ html: sidebarBody() });
    // A number on the sidebar icon, so workflows waiting on you are noticed even when the status bar is quiet.
    const n = waitingCount();
    try {
      sidebarView.badge = n ? { value: n, tooltip: `${plural(n, 'workflow')} waiting on you` } : undefined;
    } catch {
      // older VS Code without view badges
    }
  }
}

// The buttons on a workflow: Resume, Dismiss, Mark as checked and Undo.
async function doAct(act, run) {
  const r = lastRuns.find((x) => x.run === run);
  const name = r ? r.label : 'this workflow';
  if (act === 'resume') {
    const prompt = `Resume my workflow "${name}" (run ${run}). Keep the tasks that already finished.`;
    await vscode.env.clipboard.writeText(prompt);
    vscode.window.showInformationMessage(
      `Copied a message for Claude. Paste it into Claude Code's chat (the one that started this workflow, if it is still open) and press Enter.`,
    );
    return;
  }
  const change = (fn) => {
    const st = readState();
    fn(st);
    try {
      writeState(st);
    } catch (err) {
      vscode.window.showErrorMessage(`Workflow Progress could not save that: ${err && err.message ? err.message : err}`);
    }
    refresh();
  };
  if (act === 'check') change((st) => (st.checked[run] = Date.now()));
  if (act === 'uncheck') change((st) => delete st.checked[run]);
  if (act === 'dismiss') {
    change((st) => (st.dismissed[run] = Date.now()));
    const pick = await vscode.window.showInformationMessage(`Hid "${name}".`, 'Undo');
    if (pick === 'Undo') change((st) => delete st.dismissed[run]);
  }
}

function openPanel(target) {
  if (typeof target === 'string') selected = target;
  refresh();
  if (panel) {
    panel.reveal(undefined, true);
  } else {
    panel = vscode.window.createWebviewPanel('workflowProgress', 'Claude Progress', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true });
    panel.webview.html = shellHtml(newNonce(), 'body { padding: 16px 20px 32px; max-width: 760px; background: var(--vscode-editor-background); }', 'select');
    panel.webview.onDidReceiveMessage((m) => {
      if (m && m.act) return doAct(m.act, m.run);
      if (m && m.select) selected = m.select;
      updateViews();
    });
    panel.onDidChangeViewState(() => updateViews());
    panel.onDidDispose(() => {
      panel = null;
      updateViews();
    });
  }
  updateViews();
}

// The "Workflows" view in the Claude Progress sidebar: workflows stacked top to bottom.
const sidebarProvider = {
  resolveWebviewView(view) {
    sidebarView = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = shellHtml(newNonce(), 'body { padding: 8px 10px 16px; }', 'open');
    view.webview.onDidReceiveMessage((m) => {
      if (m && m.act) doAct(m.act, m.run);
      else if (m && m.open) openPanel(m.open);
      else updateViews();
    });
    view.onDidChangeVisibility(() => view.visible && updateViews());
    view.onDidDispose(() => {
      sidebarView = null;
    });
  },
};

// ---------------------------------------------------------------- expected task count

async function setExpected() {
  refresh();
  if (lastRuns.length === 0) {
    vscode.window.showInformationMessage('No workflows found for this project.');
    return;
  }
  let run = lastRuns[0];
  if (lastRuns.length > 1) {
    const pick = await vscode.window.showQuickPick(
      lastRuns.map((r) => ({ label: r.fullLabel, description: `${pctOf(r.ok, r.total)}% done`, detail: statusLine(r), run: r.run })),
      { title: 'Which workflow?', placeHolder: 'Pick the workflow to set its number of tasks' }
    );
    if (!pick) return;
    run = lastRuns.find((r) => r.run === pick.run);
  }
  const value = await vscode.window.showInputBox({
    title: `How many tasks will "${run.fullLabel}" run in total?`,
    prompt: 'The progress bar measures against this number. Leave it as is if you are not sure.',
    value: String(run.total),
    validateInput: (v) => (/^\d+$/.test(v) && Number(v) > 0 ? undefined : 'Enter a whole number above 0'),
  });
  if (!value) return;
  const map = readExpected();
  map[run.run] = Number(value);
  fs.writeFileSync(expectedFile(), JSON.stringify(map, null, 2) + '\n');
  refresh();
}

module.exports = { activate, deactivate };
