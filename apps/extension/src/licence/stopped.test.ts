import type { Licence } from '@internal/extension-licence/entitlement';
import { describe, expect, it } from 'vitest';
import { stoppedReason } from './stopped';

const DAY = 24 * 60 * 60 * 1000;
const installedAt = Temporal.Instant.from('2026-10-01T00:00:00Z').epochMilliseconds;
const now = installedAt + 400 * DAY;
const licence = (overrides: Partial<Licence>): Licence => ({
  key: 'VINIMAL-1',
  status: 'granted',
  grantedAt: now - DAY,
  nextCheckAt: now + DAY,
  ...overrides,
});

describe('stoppedReason', () => {
  it('lets the keys work in the trial, with a live key, and just before expiry', () => {
    expect(stoppedReason({ installedAt, licence: undefined, now: installedAt })).toBeUndefined();
    expect(stoppedReason({ installedAt, licence: licence({}), now })).toBeUndefined();
    expect(
      stoppedReason({ installedAt, licence: licence({ expiresAt: now + 1 }), now }),
    ).toBeUndefined();
  });

  it('keeps keys working during the trial even if an attached key is expired or ended', () => {
    const activeTrialInstall = now - DAY;
    expect(
      stoppedReason({ installedAt: activeTrialInstall, licence: licence({ expiresAt: now }), now }),
    ).toBeUndefined();
    expect(
      stoppedReason({
        installedAt: activeTrialInstall,
        licence: licence({ status: 'ended' }),
        now,
      }),
    ).toBeUndefined();
  });

  it('distinguishes an expired One year key from an ended licence and an ended trial', () => {
    expect(stoppedReason({ installedAt, licence: licence({ expiresAt: now }), now })).toBe(
      'expired',
    );
    expect(stoppedReason({ installedAt, licence: licence({ status: 'ended' }), now })).toBe(
      'ended',
    );
    expect(
      stoppedReason({
        installedAt,
        licence: licence({ status: 'ended', expiresAt: now + DAY }),
        now,
      }),
    ).toBe('ended');
    expect(stoppedReason({ installedAt, licence: undefined, now })).toBe('trial-ended');
  });

  it('reports unreachable after the offline grace window, unless the key already expired', () => {
    const staleGrantedAt = now - 15 * DAY;
    expect(
      stoppedReason({ installedAt, licence: licence({ grantedAt: staleGrantedAt }), now }),
    ).toBe('unreachable');
    expect(
      stoppedReason({
        installedAt,
        licence: licence({ grantedAt: staleGrantedAt, expiresAt: now }),
        now,
      }),
    ).toBe('expired');
  });
});
