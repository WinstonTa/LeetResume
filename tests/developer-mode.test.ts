import { describe, expect, it, vi } from 'vitest';
import { DEVELOPER_MODE_KEY, followDeveloperMode } from '../core/developer-mode';

function setup(stored: unknown) {
  const hide = vi.fn();
  const show = vi.fn(() => hide);
  let listener: (changes: Record<string, { newValue?: unknown }>) => void = () => {};
  const ready = followDeveloperMode({ read: async () => stored, onChanged: (l) => (listener = l), show });
  const flip = (newValue: unknown) => listener({ [DEVELOPER_MODE_KEY]: { newValue } });
  return { show, hide, ready, flip, other: () => listener({ settings: { newValue: 1 } }) };
}

describe('followDeveloperMode', () => {
  it.each([undefined, false, 'true'])('shows nothing when stored as %s', async (stored) => {
    const t = setup(stored);
    await t.ready;
    expect(t.show).not.toHaveBeenCalled();
  });

  it('follows the switch without a reload, showing the tool only once', async () => {
    const t = setup(true);
    await t.ready;
    t.flip(true);
    t.other();
    expect(t.show).toHaveBeenCalledTimes(1);
    t.flip(false);
    expect(t.hide).toHaveBeenCalledTimes(1);
    t.flip(true);
    expect(t.show).toHaveBeenCalledTimes(2);
  });

  it('keeps a change made while the stored value was still loading', async () => {
    const t = setup(true);
    t.flip(false);
    await t.ready;
    expect(t.show).not.toHaveBeenCalled();
  });
});
