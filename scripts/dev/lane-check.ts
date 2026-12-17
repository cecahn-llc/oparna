/** What does the Machine plane actually see on this machine right now? */
import { machineView } from '../../lib/machine/lanes';

async function main() {
  const v = await machineView();
  console.log(`repos: ${v.repos.length}  system: ${v.system.length}  errors: ${v.errors.length}`);
  for (const e of v.errors) console.log('  !!', e);
  for (const r of v.repos) {
    console.log(`\n${r.name}`);
    for (const l of r.lanes) {
      const tag = l.stranded ? 'STRANDED' : l.isWorktree ? 'worktree' : 'primary';
      console.log(
        `  [${tag}] ${l.branch ?? '(no branch)'}${l.issueNumber ? ` #${l.issueNumber}` : ''}` +
          `  sessions=${l.sessions.length} servers=${l.servers.length}` +
          `${l.dirty ? ' DIRTY' : ''}${l.unpushed ? ` +${l.unpushed}` : ''}` +
          `${l.pr ? ` PR#${l.pr.number} ${l.pr.state}` : ''}`,
      );
      console.log(l.reapBlockedBy ? `        reap blocked: ${l.reapBlockedBy}` : '        REAPABLE');
      for (const s of l.servers) console.log(`        server ${s.command} ${s.url}`);
    }
  }
  console.log(`\nsystem (never killable): ${v.system.map((s) => s.command).join(', ')}`);
}

void main();
