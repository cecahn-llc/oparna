import 'server-only';

import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Reading Claude Code's stored transcripts.
 *
 * **These are a different data source from the live roster, and must never be conflated.**
 * `claude agents --json` reports running processes; this reports conversations on disk, almost all
 * of which ended. A list of things you can stop that included things already stopped would be
 * wrong in the one way that matters.
 *
 * **The format is explicitly internal and version-unstable**, by Anthropic's own documentation, and
 * a power cut can truncate the final line of an append-only file mid-write. So nothing here assumes
 * a schema: records are read for the fields they happen to carry, unknown types are ignored, and a
 * line that will not parse is skipped rather than failing the file. The crash is precisely when
 * this screen matters most, so a broken last record must not cost you the transcript.
 */

/** One directory per working directory, one `<session-id>.jsonl` per session. */
const PROJECTS_ROOT = join(homedir(), '.claude', 'projects');

/**
 * How much of the end of a transcript is read.
 *
 * **Measured, not guessed** (547 transcripts, 2026-09-20). Title records are re-appended on every
 * change, so the tail is both freshest and cheapest: 16 KiB names 265 of them, 64 KiB names 429,
 * and 1 MiB names 434 — five more sessions for ten times the I/O (306 MB and 924 ms against 29 MB
 * and 173 ms). 64 KiB is where the curve flattens.
 */
const TAIL_BYTES = 64 * 1024;

/**
 * How much of the start is read, and only for a file whose tail named it nothing.
 *
 * A head pass rescues **no titles at all** — measured across the same corpus, every title the head
 * holds the tail holds too, which is what re-appending implies and is worth having checked. It
 * earns its place only for the first user message, the last resort below.
 */
const HEAD_BYTES = 32 * 1024;

/** What a transcript can be called, in descending order of how much it was worth. */
export type LabelSource = 'title' | 'last prompt' | 'first message';

export type TranscriptSummary = {
  /** The filename stem, which is the id `--session-id` takes. */
  sessionId: string;
  file: string;
  /** Recorded inside the transcript. The directory name is a lossy encoding and is never used. */
  cwd: string | null;
  /** The branch the conversation ran on, which is what you would recognise it by. */
  branch: string | null;
  /** Null when the transcript holds nothing a person could recognise it by. */
  label: string | null;
  labelSource: LabelSource | null;
  /**
   * When the conversation itself last ran — the last record that carries a clock, not the file's.
   *
   * **mtime is the wrong answer and looks like the right one.** Anything that appends to a closed
   * transcript moves it: ending a session writes a `cost-state` record, and `/cleanup` ending 52 at
   * once stamps all 52 with the same minute. Measured over 547 here, 243 have an mtime more than an
   * hour past their last real message, the 90th percentile gap is 13 days and the worst is 35 — so
   * mtime would have misdated a third of the list and sorted it wrong at the same time. It remains
   * the fallback for the four transcripts with no timestamped record at all.
   */
  lastRun: number;
  bytes: number;
};

type Scanned = {
  title: string | null;
  lastPrompt: string | null;
  cwd: string | null;
  branch: string | null;
  /** Epoch ms of the last record that carried one, or null. */
  lastAt: number | null;
};

/** Read `len` bytes at `start`. Returns '' rather than throwing on a file that moved underneath us. */
function slice(file: string, start: number, len: number): string {
  if (len <= 0) return '';
  let fd: number | null = null;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(len);
    const read = readSync(fd, buf, 0, len, start);
    return buf.subarray(0, read).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* the descriptor is going away with the request either way */
      }
    }
  }
}

/**
 * Split a byte slice into whole JSONL lines.
 *
 * When the slice does not start at byte 0 its first line is a fragment of a record, so it is
 * dropped. A trailing fragment — the truncated last write of an unclean shutdown — needs no special
 * case: it simply fails to parse and is skipped with every other unreadable line.
 */
function linesOf(text: string, fromStart: boolean): string[] {
  const lines = text.split('\n');
  if (!fromStart) lines.shift();
  return lines;
}

/** Pull the fields we care about out of whatever records these lines turn out to hold. */
export function scanLines(lines: readonly string[]): Scanned {
  const found: Scanned = { title: null, lastPrompt: null, cwd: null, branch: null, lastAt: null };

  for (const line of lines) {
    if (!line.trim()) continue;
    let record: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== 'object' || parsed === null) continue;
      record = parsed as Record<string, unknown>;
    } catch {
      // A truncated or otherwise unreadable record. Skipping it is the whole tolerance requirement.
      continue;
    }

    // Last one wins: these records are re-appended, so the last is the current value.
    if (typeof record.aiTitle === 'string' && record.aiTitle.trim()) found.title = record.aiTitle.trim();
    else if (typeof record.customTitle === 'string' && record.customTitle.trim()) {
      found.title = record.customTitle.trim();
    }
    if (typeof record.lastPrompt === 'string' && record.lastPrompt.trim()) {
      found.lastPrompt = record.lastPrompt.trim();
    }
    if (typeof record.cwd === 'string' && record.cwd) found.cwd = record.cwd;
    if (typeof record.gitBranch === 'string' && record.gitBranch) found.branch = record.gitBranch;
    if (typeof record.timestamp === 'string') {
      const at = Date.parse(record.timestamp);
      if (Number.isFinite(at)) found.lastAt = at;
    }
  }

  return found;
}

/** Local-command output, injected by the harness rather than typed. Never a name for a session. */
const HARNESS_PREAMBLE = /^caveat: the messages below were generated by the user/i;

/**
 * The first thing a person actually said, as a last resort for a session nobody ever titled.
 *
 * It rescues 16 of the 74 transcripts that have neither a title nor a recorded prompt. The rest
 * have no user message at all — nothing was ever said in them — and are dropped by `sessionsView`.
 */
export function firstUserText(lines: readonly string[]): string | null {
  for (const line of lines) {
    if (!line.trim()) continue;
    let record: { type?: unknown; message?: { content?: unknown } };
    try {
      record = JSON.parse(line) as typeof record;
    } catch {
      continue;
    }
    if (record?.type !== 'user') continue;

    const content = record.message?.content;
    let text = '';
    if (typeof content === 'string') text = content;
    else if (Array.isArray(content)) {
      const block = content.find(
        (c): c is { type: string; text: string } =>
          typeof c === 'object' && c !== null && (c as { type?: unknown }).type === 'text',
      );
      text = block?.text ?? '';
    }

    // Strip the harness's XML wrappers — <command-name>, <system-reminder> and friends — so what is
    // left is the sentence rather than its packaging.
    text = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (HARNESS_PREAMBLE.test(text)) continue;
    if (text.length > 3) return text;
  }
  return null;
}

/** Summarise one transcript. Never throws: an unreadable file comes back labelled `null`. */
export function readTranscript(file: string, sessionId: string): TranscriptSummary {
  let bytes = 0;
  let mtime = 0;
  try {
    const st = statSync(file);
    bytes = st.size;
    mtime = st.mtimeMs;
  } catch {
    return { sessionId, file, cwd: null, branch: null, label: null, labelSource: null, lastRun: 0, bytes: 0 };
  }

  const start = Math.max(0, bytes - TAIL_BYTES);
  const tail = linesOf(slice(file, start, bytes - start), start === 0);
  const found = scanLines(tail);

  let label = found.title;
  let labelSource: LabelSource | null = label ? 'title' : null;
  if (!label && found.lastPrompt) {
    label = found.lastPrompt;
    labelSource = 'last prompt';
  }
  if (!label) {
    // The tail already holds the whole file when the file is small; only a big one needs the extra
    // read, which is why this is measured in a handful of files rather than hundreds.
    const head = start === 0 ? tail : linesOf(slice(file, 0, Math.min(bytes, HEAD_BYTES)), true);
    const said = firstUserText(head);
    if (said) {
      label = said;
      labelSource = 'first message';
    }
    // A big file's head can carry the cwd its tail somehow lacked. Cheap, already read.
    if (!found.cwd) {
      const fromHead = scanLines(head);
      found.cwd ??= fromHead.cwd;
      found.branch ??= fromHead.branch;
      found.lastAt ??= fromHead.lastAt;
    }
  }

  return {
    sessionId,
    file,
    cwd: found.cwd,
    branch: found.branch,
    label,
    labelSource,
    lastRun: found.lastAt ?? mtime,
    bytes,
  };
}

/**
 * Every stored transcript on this machine.
 *
 * **Depth exactly two.** `~/.claude/projects/<dir>/<session-id>.jsonl` is a session; anything deeper
 * is not. The subdirectories hold subagent transcripts and memory files — 2,187 of them against 547
 * real sessions here, so walking the tree recursively would report four times as many sessions as
 * exist, almost all of them unresumable fragments.
 */
export function scanTranscripts(root: string = PROJECTS_ROOT): {
  transcripts: TranscriptSummary[];
  error: string | null;
} {
  let dirs: string[];
  try {
    // ~/.claude/projects, read at runtime — never part of the build output.
    dirs = readdirSync(/*turbopackIgnore: true*/ root);
  } catch (err) {
    return { transcripts: [], error: (err as Error).message };
  }

  const transcripts: TranscriptSummary[] = [];
  for (const dir of dirs) {
    let entries: string[];
    try {
      entries = readdirSync(join(root, dir));
    } catch {
      // A directory that vanished between the listing and the read. Not worth a banner.
      continue;
    }
    for (const entry of entries) {
      if (!entry.endsWith('.jsonl')) continue;
      transcripts.push(readTranscript(join(root, dir, entry), entry.slice(0, -'.jsonl'.length)));
    }
  }

  return { transcripts, error: null };
}
