import { afterEach, describe, expect, it, vi } from 'vitest';
import { setTabDeclaration } from '../declaration';
import { isSiteDisabled } from '../sites';
import { iconStateOf, TITLES, toggleTabSite } from './icon';
import { iconPaths } from './icon-paths';

describe('TITLES', () => {
  it('substitutes local files when a tab has no hostname, and distinguishes on from off', () => {
    expect(TITLES.on('')).toContain('local files');
    expect(TITLES.off('')).toContain('local files');
    expect(TITLES.on('yozz.app')).toContain('yozz.app');
    expect(TITLES.on('yozz.app')).not.toBe(TITLES.off('yozz.app'));
  });
});

describe('iconStateOf', () => {
  const site = { hostname: 'mail.google.com' };

  it('shows a site that declares Vinimal off as such, over the user’s choice', () => {
    expect(iconStateOf({ site, isDeclaredOff: true, isDisabled: false })).toBe('declared-off');
    expect(iconStateOf({ site, isDeclaredOff: true, isDisabled: true })).toBe('declared-off');
  });

  it('is unavailable where Vinimal can’t run, over declared-off and the user’s choice', () => {
    expect(iconStateOf({ site: undefined, isDeclaredOff: true, isDisabled: true })).toBe(
      'unavailable',
    );
  });

  it('is the user’s choice otherwise', () => {
    expect(iconStateOf({ site, isDeclaredOff: false, isDisabled: false })).toBe('on');
    expect(iconStateOf({ site, isDeclaredOff: false, isDisabled: true })).toBe('off');
  });
});

describe('iconPaths', () => {
  it('draws a site that declares Vinimal off with the disabled key', () => {
    expect(iconPaths('declared-off')).toEqual(iconPaths('off'));
  });

  it('marks a stopped key at both sizes, but leaves unavailable unmarked', () => {
    expect(iconPaths('on', true)).toEqual({
      16: 'icons/on-stopped-16.png',
      32: 'icons/on-stopped-32.png',
    });
    expect(iconPaths('off', true)).toEqual({
      16: 'icons/off-stopped-16.png',
      32: 'icons/off-stopped-32.png',
    });
    expect(iconPaths('declared-off', true)).toEqual(iconPaths('off', true));
    expect(iconPaths('unavailable', true)).toEqual(iconPaths('unavailable'));
  });
});

describe('toggleTabSite', () => {
  const stubChrome = (
    tabs: Record<number, string | undefined>,
    hooks?: {
      onSyncGet?: () => Promise<void>;
      onSyncSet?: () => void;
      onSyncRemove?: () => void;
    },
  ) => {
    const makeArea = (areaHooks?: typeof hooks) => {
      const items = new Map<string, unknown>();
      return {
        get: async (key: string | null) => {
          await areaHooks?.onSyncGet?.();
          if (key === null) return Object.fromEntries(items);
          return items.has(key) ? { [key]: items.get(key) } : {};
        },
        set: async (value: Record<string, unknown>) => {
          areaHooks?.onSyncSet?.();
          for (const [key, item] of Object.entries(value)) items.set(key, item);
        },
        remove: async (key: string) => {
          areaHooks?.onSyncRemove?.();
          items.delete(key);
        },
      };
    };
    vi.stubGlobal('chrome', {
      storage: { sync: makeArea(hooks), session: makeArea() },
      tabs: {
        get: async (tabId: number) => {
          if (!(tabId in tabs)) throw new Error('No tab');
          return { id: tabId, url: tabs[tabId] };
        },
      },
      extension: { isAllowedFileSchemeAccess: async () => false },
    });
  };

  afterEach(() => vi.unstubAllGlobals());

  it('disables an enabled site, and enables it again on the next toggle', async () => {
    stubChrome({ 1: 'https://mail.google.com/mail/u/0/' });
    expect(await toggleTabSite(1)).toEqual({
      hostname: 'mail.google.com',
      isEnabled: false,
    });
    expect(await isSiteDisabled('mail.google.com')).toBe(true);

    expect(await toggleTabSite(1)).toEqual({
      hostname: 'mail.google.com',
      isEnabled: true,
    });
    expect(await isSiteDisabled('mail.google.com')).toBe(false);
  });

  it('serialises two toggles fired at once so the second waits for the first write', async () => {
    const syncOperations: string[] = [];
    const firstReadStarted = Promise.withResolvers<void>();
    const releaseFirstRead = Promise.withResolvers<void>();
    stubChrome(
      { 1: 'https://mail.google.com/mail/u/0/' },
      {
        onSyncGet: async () => {
          syncOperations.push('get');
          if (syncOperations.length === 1) {
            firstReadStarted.resolve();
            await releaseFirstRead.promise;
          }
        },
        onSyncSet: () => {
          syncOperations.push('set');
        },
        onSyncRemove: () => {
          syncOperations.push('remove');
        },
      },
    );

    const firstToggle = toggleTabSite(1);
    const secondToggle = toggleTabSite(1);
    await firstReadStarted.promise;
    expect(syncOperations).toEqual(['get']);

    releaseFirstRead.resolve();
    expect(await Promise.all([firstToggle, secondToggle])).toEqual([
      { hostname: 'mail.google.com', isEnabled: false },
      { hostname: 'mail.google.com', isEnabled: true },
    ]);
    expect(syncOperations).toEqual(['get', 'set', 'get', 'remove']);
    expect(await isSiteDisabled('mail.google.com')).toBe(false);
  });

  it('does nothing on a page that declares Vinimal off, leaving the disabled list untouched', async () => {
    stubChrome({ 1: 'https://vinimal.fishball.app/' });
    await setTabDeclaration(1, { documentId: 'doc-1', isOff: true });
    expect(await toggleTabSite(1)).toBeUndefined();
    expect(await isSiteDisabled('vinimal.fishball.app')).toBe(false);
  });

  it('does nothing where Vinimal can’t run or when the tab no longer exists', async () => {
    stubChrome({ 1: 'chrome://extensions/' });
    expect(await toggleTabSite(1)).toBeUndefined();
    expect(await toggleTabSite(999)).toBeUndefined();
  });
});
