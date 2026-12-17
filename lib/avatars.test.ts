import { describe, expect, it } from 'vitest';

import { avatarsToFetch, imageTypeOf } from './avatars';

const OLD = 'https://github.com/brianthomas17.png?size=64';
const NEW = 'https://avatars.githubusercontent.com/u/61753371?s=64&v=4';

/**
 * The bug this guards was found by driving the UI, not by reading the code: the poll log showed
 * `[avatars] mirrored 2` on every single pass, forever, when it should have gone quiet after the
 * first.
 *
 * The cause is that a poll rewrites assignees one board at a time, so mid-pass the same person
 * genuinely has the old URL on the items already refreshed and the new one on the rest. Asking
 * "does this row match what we stored?" then finds a mismatch every time — and since the row order
 * is not fixed, the answer alternates between the two URLs and never settles.
 */
describe('avatarsToFetch', () => {
  it('fetches someone we hold no picture for', () => {
    expect(avatarsToFetch(new Map([['dk', [NEW]]]), new Map())).toEqual([{ login: 'dk', url: NEW }]);
  });

  it('does nothing when what we hold is what they serve', () => {
    expect(avatarsToFetch(new Map([['dk', [NEW]]]), new Map([['dk', NEW]]))).toEqual([]);
  });

  it('re-fetches when they have genuinely changed their picture', () => {
    expect(avatarsToFetch(new Map([['dk', [NEW]]]), new Map([['dk', OLD]]))).toEqual([
      { login: 'dk', url: NEW },
    ]);
  });

  it('stays quiet mid-poll, when one person carries both the old and the new URL', () => {
    // THE REGRESSION. We hold NEW; the mirror still has OLD on boards not yet refreshed. Holding a
    // picture they currently serve is enough — asking about the other row is what looped.
    expect(avatarsToFetch(new Map([['bt', [OLD, NEW]]]), new Map([['bt', NEW]]))).toEqual([]);
    expect(avatarsToFetch(new Map([['bt', [NEW, OLD]]]), new Map([['bt', OLD]]))).toEqual([]);
  });

  it('picks the same URL whichever order the rows arrive in', () => {
    // The other half of the loop: an unstable choice meant two passes disagreed and each undid the
    // other. Nothing guarantees row order out of the database, so the pick has to be deterministic.
    const a = avatarsToFetch(new Map([['bt', [OLD, NEW]]]), new Map());
    const b = avatarsToFetch(new Map([['bt', [NEW, OLD]]]), new Map());
    expect(a).toEqual(b);
  });

  it('converges: whatever it fetches first is what it then holds and stops asking for', () => {
    const urls = new Map([['bt', [OLD, NEW]]]);
    const [first] = avatarsToFetch(urls, new Map());
    expect(avatarsToFetch(urls, new Map([[first.login, first.url]]))).toEqual([]);
  });

  it('ignores anyone with no URL at all rather than fetching nothing', () => {
    expect(avatarsToFetch(new Map([['nobody', []]]), new Map())).toEqual([]);
  });

  it('handles several people independently', () => {
    const todo = avatarsToFetch(
      new Map([
        ['settled', [NEW]],
        ['missing', [OLD]],
      ]),
      new Map([['settled', NEW]]),
    );
    expect(todo).toEqual([{ login: 'missing', url: OLD }]);
  });
});

/**
 * This value reaches an HTML sink.
 *
 * It is interpolated into a `data:` URI which the page splices into a raw `<style>` block, so a
 * media type carrying a quote or a closing tag would escape the declaration. The bytes are base64
 * and cannot; the type can. GitHub will not do this — but "the third party is well behaved" is not
 * the property to rest on when an allowlist costs one line.
 */
describe('imageTypeOf', () => {
  it('keeps the image types an avatar can legitimately be', () => {
    for (const t of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) {
      expect(imageTypeOf(t)).toBe(t);
    }
  });

  it('ignores parameters and casing, which are legal in the header', () => {
    expect(imageTypeOf('image/PNG; charset=binary')).toBe('image/png');
    expect(imageTypeOf('  image/jpeg  ')).toBe('image/jpeg');
  });

  it('refuses anything that could break out of the style declaration', () => {
    expect(imageTypeOf('image/png") } body { display: none } .x { a: url("')).toBe('image/png');
    expect(imageTypeOf('image/png</style><script>alert(1)</script>')).toBe('image/png');
  });

  it('falls back rather than storing an unexpected or absent type', () => {
    expect(imageTypeOf(null)).toBe('image/png');
    expect(imageTypeOf('')).toBe('image/png');
    expect(imageTypeOf('text/html')).toBe('image/png');
    expect(imageTypeOf('application/octet-stream')).toBe('image/png');
  });
});
