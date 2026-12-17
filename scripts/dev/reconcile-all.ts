/** Force a full pass over every polled repo and print what it did. */
import { reconcileAll } from '../../lib/poll';
async function main() {
  const pass = await reconcileAll();
  for (const r of pass.results) {
    console.log(`${r.repo}: ${r.seen} items, ${r.removed} removed, cost ${r.cost}${r.error ? ` ERROR ${r.error}` : ''}`);
  }
  console.log(`total cost: ${pass.cost} over ${pass.requests} request(s)`);
}
void main();
