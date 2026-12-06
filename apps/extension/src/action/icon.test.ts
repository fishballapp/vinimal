import { afterEach, describe, expect, it, vi } from 'vitest';
import { setTabDeclaration } from '../declaration';
import { isSiteDisabled } from '../sites';
import { toggleTabSite } from './icon';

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
});
