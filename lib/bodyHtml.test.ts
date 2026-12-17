import { describe, expect, it } from 'vitest';

import { prepareBodyHtml } from './bodyHtml';

describe('prepareBodyHtml', () => {
  it('sends links out to a new tab', () => {
    expect(prepareBodyHtml('<p><a href="https://x.test">x</a></p>')).toBe(
      '<p><a target="_blank" rel="noreferrer" href="https://x.test">x</a></p>',
    );
  });

  it('strips scripts and styles, defensively', () => {
    expect(prepareBodyHtml('<p>a</p><script>alert(1)</script><style>p{}</style>')).toBe('<p>a</p>');
  });

  it('strips inline event handlers', () => {
    expect(prepareBodyHtml('<img src="a.png" onerror="alert(1)">')).toBe('<img src="a.png">');
  });

  it('leaves ordinary markup alone', () => {
    const html = '<ul class="contains-task-list"><li><input type="checkbox" disabled> done</li></ul>';
    expect(prepareBodyHtml(html)).toBe(html);
  });

  it('leaves text that merely looks like a handler alone', () => {
    const html = '<p>set online = true</p><pre><code>&lt;button onclick="go()"&gt;</code></pre>';
    expect(prepareBodyHtml(html)).toBe(html);
  });
});
