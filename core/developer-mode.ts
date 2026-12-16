// "Developer mode" is a switch in the popup that shows the log button on problem
// pages, so anyone can send a bug report without installing a special build.
export const DEVELOPER_MODE_KEY = 'developerMode';

interface Changes {
  [key: string]: { newValue?: unknown };
}

export interface DeveloperModeDeps {
  read(): Promise<unknown>;
  onChanged(listener: (changes: Changes) => void): void;
  /** Shows the tool and returns how to remove it. */
  show(): () => void;
}

/** Keeps the tool on the page in step with the switch, including while the tab stays open. */
export async function followDeveloperMode(deps: DeveloperModeDeps): Promise<void> {
  let hide: (() => void) | null = null;
  let changed = false;
  const apply = (value: unknown) => {
    if (value === true) hide ??= deps.show();
    else {
      hide?.();
      hide = null;
    }
  };
  deps.onChanged((changes) => {
    const change = changes[DEVELOPER_MODE_KEY];
    if (!change) return;
    changed = true;
    apply(change.newValue);
  });
  const stored = await deps.read();
  if (!changed) apply(stored); // a flip during the read is newer than what was read
}
