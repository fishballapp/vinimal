import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSiteStatus } from './site-messages';
import { answerSite } from './site-status';

const DAY = 24 * 60 * 60 * 1000;
const now = Temporal.Instant.from('2026-10-16T00:00:00Z').epochMilliseconds;
const site = { origin: 'https://vinimal.fishball.app' };
const release = { allowsLocalhost: false, now };

/** `chrome.storage` holding these items, as the worker reads them. */
const stubStorage = ({ sync = {}, local = {} }: { sync?: object; local?: object }) => {
  const area = (items: Record<string, unknown>) => ({
    get: async (keys: string | string[]) =>
      Object.fromEntries([keys].flat().flatMap(key => (key in items ? [[key, items[key]]] : []))),
  });
  vi.stubGlobal('chrome', { storage: { sync: area({ ...sync }), local: area({ ...local }) } });
};

describe('answerSite', () => {
  beforeEach(() => stubStorage({ local: { installedAt: now - DAY } }));
  afterEach(() => vi.unstubAllGlobals());

  it('says Vinimal is on, in the trial', async () => {
    expect(await answerSite({ type: 'status' }, site, release)).toEqual({ isEnabled: true });
  });

  it('answers from vinimal.fsh.ba too, keeping each host’s own on and off', async () => {
    const newSite = { origin: 'https://vinimal.fsh.ba' };
    expect(await answerSite({ type: 'status' }, newSite, release)).toEqual({ isEnabled: true });
    stubStorage({
      sync: { 'disabled:vinimal.fsh.ba': now - DAY },
      local: { installedAt: now - DAY },
    });
    expect(await answerSite({ type: 'status' }, newSite, release)).toEqual({ isEnabled: false });
    expect(await answerSite({ type: 'status' }, site, release)).toEqual({ isEnabled: true });
  });

  it('reports why the keys stopped, including on a host toggled off', async () => {
    stubStorage({ local: { installedAt: now - 30 * DAY } });
    expect(await answerSite({ type: 'status' }, site, release)).toEqual({
      isEnabled: true,
      stoppedReason: 'trial-ended',
    });

    stubStorage({
      sync: { 'disabled:vinimal.fishball.app': now - DAY },
      local: { installedAt: now - 30 * DAY },
    });
    expect(await answerSite({ type: 'status' }, site, release)).toEqual({
      isEnabled: false,
      stoppedReason: 'trial-ended',
    });
  });

  it('answers the dev server only in a build that isn’t a release', async () => {
    const devServer = { origin: 'http://localhost:4321' };
    expect(await answerSite({ type: 'status' }, devServer, release)).toBeUndefined();
    expect(await answerSite({ type: 'status' }, devServer, { allowsLocalhost: true, now })).toEqual(
      { isEnabled: true },
    );
  });

  it('answers nothing to another page, or to a message it doesn’t know', async () => {
    expect(
      await answerSite({ type: 'status' }, { origin: 'https://example.com' }, release),
    ).toBeUndefined();
    expect(await answerSite({ type: 'status' }, {}, release)).toBeUndefined();
    for (const message of [
      undefined,
      'status',
      { type: 'licence' },
      { type: 'activate-licence' },
    ]) {
      expect(await answerSite(message, site, release)).toBeUndefined();
    }
  });
});

describe('readSiteStatus', () => {
  it('decodes valid replies with or without a stopped reason', () => {
    expect(readSiteStatus({ isEnabled: true })).toEqual({ isEnabled: true });
    expect(readSiteStatus({ isEnabled: false, stoppedReason: 'expired' })).toEqual({
      isEnabled: false,
      stoppedReason: 'expired',
    });
  });

  it('returns undefined for malformed replies and unknown stopped reasons', () => {
    for (const reply of [
      undefined,
      null,
      'ok',
      {},
      { isEnabled: 'yes' },
      { isEnabled: true, stoppedReason: 'unknown' },
    ]) {
      expect(readSiteStatus(reply)).toBeUndefined();
    }
  });
});
