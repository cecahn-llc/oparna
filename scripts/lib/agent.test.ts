import { describe, expect, it } from 'vitest';

import { buildPath, escapeXml, plistPath, port, renderPlist, show } from './agent.mjs';

describe('renderPlist', () => {
  it('fills every placeholder, escaping XML', () => {
    expect(renderPlist('<s>{{A}}</s><s>{{B}}</s>', { A: '/x & y', B: 3939 })).toBe(
      '<s>/x &amp; y</s><s>3939</s>',
    );
  });

  it('refuses to leave a placeholder unfilled', () => {
    expect(() => renderPlist('{{MISSING}}', {})).toThrow(/MISSING/);
  });
});

describe('buildPath', () => {
  it('puts the tools’ dirs first, in order, then the system dirs, without repeats', () => {
    expect(
      buildPath({
        gh: '/opt/homebrew/bin/gh',
        tmux: '/opt/homebrew/bin/tmux',
        claude: '/Users/u/.local/bin/claude',
        node: '/opt/homebrew/bin/node',
      }),
    ).toBe('/opt/homebrew/bin:/Users/u/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin');
  });

  it('skips a missing tool', () => {
    expect(buildPath({ gh: null, node: '/usr/local/bin/node' })).toBe(
      '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    );
  });
});

describe('helpers', () => {
  it('installs into the user’s LaunchAgents', () => {
    expect(plistPath('/Users/u')).toBe('/Users/u/Library/LaunchAgents/dev.oparna.plist');
  });

  it('escapes quotes too', () => {
    expect(escapeXml('a"b<c>')).toBe('a&quot;b&lt;c&gt;');
  });

  it('quotes only what needs it', () => {
    expect(show('launchctl', ['bootout', 'gui/501/dev.oparna'])).toBe('launchctl bootout gui/501/dev.oparna');
    expect(show('rm', ['/a b'])).toBe(`rm '/a b'`);
  });
});

describe('port', () => {
  it('defaults to 3939', () => {
    expect(port(undefined)).toBe(3939);
    expect(port('')).toBe(3939);
  });
  it('takes PORT when it is a real port', () => {
    expect(port('4000')).toBe(4000);
    expect(port(' 8080 ')).toBe(8080);
  });
  it('ignores junk', () => {
    expect(port('abc')).toBe(3939);
    expect(port('70000')).toBe(3939);
  });
});

