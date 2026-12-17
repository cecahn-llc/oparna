import { describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { writeEach } = await import('./writes');

/** #58: one refusal in a bulk write undoes that item only, and the rest still land. */
describe('writeEach', () => {
  it('settles each entry on its own and keeps going after a failure', async () => {
    const order: string[] = [];
    const ok: string[] = [];
    const failed: string[] = [];

    const result = await writeEach(
      ['a', 'b', 'c'],
      async (id) => {
        order.push(id);
        if (id === 'b') throw new Error('refused');
      },
      async (id) => {
        ok.push(id);
      },
      async (id) => {
        failed.push(id);
      },
    );

    expect(order).toEqual(['a', 'b', 'c']);
    expect(ok).toEqual(['a', 'c']);
    expect(failed).toEqual(['b']);
    expect(result).toEqual({ ok: 2, failed: 1 });
  });

  it('runs writes one at a time, never overlapping', async () => {
    let inFlight = 0;
    let peak = 0;
    await writeEach(
      [1, 2, 3, 4],
      async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight -= 1;
      },
      async () => {},
      async () => {},
    );
    expect(peak).toBe(1);
  });

  it('does not let a failing failure-handler stop the batch', async () => {
    const seen: number[] = [];
    const result = await writeEach(
      [1, 2],
      async (n) => {
        seen.push(n);
        throw new Error('refused');
      },
      async () => {},
      async () => {
        throw new Error('could not even record it');
      },
    );
    expect(seen).toEqual([1, 2]);
    expect(result).toEqual({ ok: 0, failed: 2 });
  });
});
