import { describe, expect, it } from 'vitest';

import { legacyListRedirect, listHref, parseMulti, parseState } from './listUrl';

/**
 * These tests are the guard on the bug, not on the function.
 *
 * #29's failure mode was silent: a call site dropped the position, the list still rendered, and the
 * only symptom was landing on the wrong list. Nothing threw. So what is asserted here is mostly
 * "the state survived" — the thing no runtime check would have caught.
 */
describe('listHref', () => {
  it('emits a bare route for the default position', () => {
    expect(listHref('issues', {})).toBe('/issues');
    expect(listHref('issues', { state: 'active' })).toBe('/issues');
    expect(listHref('pull_requests', {})).toBe('/prs');
  });

  it('carries the Done tab', () => {
    expect(listHref('pull_requests', { state: 'done' })).toBe('/prs?state=done');
  });

  it('carries every repo, repeated', () => {
    expect(listHref('issues', { repos: ['cecahn-llc/oparna', 'octo-org/tools'] })).toBe(
      '/issues?repo=cecahn-llc%2Foparna&repo=octo-org%2Ftools',
    );
  });

  it('carries tags and search through untouched', () => {
    expect(listHref('issues', { tags: ['later'], q: 'poll' })).toBe('/issues?tag=later&q=poll');
    expect(listHref('issues', { q: '  ' })).toBe('/issues');
  });

  it('layers what opens over the position instead of replacing it', () => {
    expect(listHref('issues', { state: 'done', repos: ['a/b'] }, { item: 'I_1' })).toBe(
      '/issues?state=done&repo=a%2Fb&item=I_1',
    );
  });

  it('drops undefined extras so an absent picker leaves no empty param', () => {
    expect(listHref('issues', {}, { item: 'I_1', picker: undefined })).toBe('/issues?item=I_1');
  });
});

describe('parsing', () => {
  it('reads anything but done as Active', () => {
    expect(parseState(undefined)).toBe('active');
    expect(parseState('nonsense')).toBe('active');
    expect(parseState('done')).toBe('done');
    expect(parseState(['done', 'active'])).toBe('done');
  });

  it('de-duplicates repeated params and drops empties', () => {
    expect(parseMulti(undefined)).toEqual([]);
    expect(parseMulti('a/b')).toEqual(['a/b']);
    expect(parseMulti(['a/b', '', 'a/b', 'c/d'])).toEqual(['a/b', 'c/d']);
  });
});

describe('legacyListRedirect — board-era links land on the clean list', () => {
  it('leaves a clean request alone', () => {
    expect(legacyListRedirect('issues', { state: 'done', repo: 'a/b' })).toBeNull();
  });

  it('drops board and view', () => {
    expect(legacyListRedirect('issues', { board: '1', view: '2' })).toBe('/issues');
  });

  it('drops closed, gap and sheet', () => {
    expect(legacyListRedirect('pull_requests', { closed: 'Merged' })).toBe('/prs');
    expect(legacyListRedirect('issues', { gap: 'x' })).toBe('/issues');
    expect(legacyListRedirect('issues', { sheet: 'settings' })).toBe('/issues');
  });

  it('keeps the open item, tab and repo filter', () => {
    expect(
      legacyListRedirect('issues', { board: '3', item: 'I_9', state: 'done', repo: ['a/b'] }),
    ).toBe('/issues?state=done&repo=a%2Fb&item=I_9');
  });
});
