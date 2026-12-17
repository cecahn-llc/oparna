/** What does the Sessions plane actually see on this machine right now? */
import { sessionsView } from '../../lib/machine/sessions';

async function main() {
  const t0 = Date.now();
  const v = await sessionsView();
  const ms = Date.now() - t0;
  const live = v.repos.reduce((n, r) => n + r.sessions.length, 0);
  console.log(
    `scanned=${v.scanned} named=${live + v.stranded.length} unnamed=${v.unnamed} ` +
      `repos=${v.repos.length} resumable=${live} stranded=${v.stranded.length} in ${ms}ms`,
  );
  for (const e of v.errors) console.log('  !!', e);
  for (const r of v.repos) {
    console.log(`\n${r.name}  (${r.sessions.length})`);
    for (const s of r.sessions.slice(0, 4)) {
      const when = new Date(s.lastRun).toISOString().slice(0, 16).replace('T', ' ');
      console.log(
        `  ${when}  ${s.branch ?? '(no branch)'}  [${s.titleSource}] ${s.title.slice(0, 64)}` +
          `${s.resumeBlockedBy ? `  BLOCKED: ${s.resumeBlockedBy}` : '  resumable'}`,
      );
    }
    if (r.sessions.length > 4) console.log(`  … ${r.sessions.length - 4} more`);
  }
  console.log(`\nstranded: ${v.stranded.length}`);
  for (const s of v.stranded.slice(0, 3)) {
    console.log(`  ${s.cwd}  ${s.title.slice(0, 50)}`);
  }
}

void main();
