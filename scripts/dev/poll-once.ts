/** Run one scheduler pass and print what it did. */
import { runDuePolls } from '../../lib/poll';
async function main() {
  const pass = await runDuePolls();
  if (pass.results.length === 0) { console.log('nothing due'); return; }
  for (const r of pass.results) {
    console.log(`${r.mode} ${r.repo}: ${r.seen} items, ${r.removed} removed, cost ${r.cost}${r.error ? ` ERROR ${r.error}` : ''}`);
  }
  console.log(`total cost: ${pass.cost} over ${pass.requests} request(s)`);
}
void main();
