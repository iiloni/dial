import { type BackupItem, type BackupOverview, DEFAULT_BACKUP_SCHEDULE } from '@dial/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { formatMoment } from '@/lib/admin';
import { CLOCK_KEY } from '@/lib/clock';
import { serverBackups, useServerBackups } from '@/lib/serverBackups';
import { removePreference, writePreference } from '@/lib/storage';
import { ServerBackups } from './ServerBackups';

vi.mock('@/lib/serverBackups', async (actual) => ({
  ...(await actual<typeof import('@/lib/serverBackups')>()),
  useServerBackups: vi.fn(),
  serverBackups: {
    create: vi.fn().mockResolvedValue({ started: true, startedAt: '2026-10-01T03:04:05.000Z' }),
    restore: vi.fn().mockResolvedValue({ started: true, startedAt: '2026-10-01T03:04:05.000Z' }),
    remove: vi.fn().mockResolvedValue({}),
    saveSchedule: vi.fn().mockResolvedValue({}),
  },
}));
vi.mock('@/components/ManagementSurface/ManagementSurface', () => ({
  ManagementSurface: ({
    open,
    title,
    footer,
    children,
  }: {
    open: boolean;
    title: string;
    footer?: ReactNode;
    children: ReactNode;
  }) =>
    open && (
      <section role="dialog" aria-label={title}>
        {children}
        {footer}
      </section>
    ),
}));

const backup = (changes: Partial<BackupItem> = {}): BackupItem => ({
  name: 'dial-backup-2026-10-01_03-04-05-manual.zip',
  kind: 'manual',
  createdAt: '2026-10-01T03:04:05.000Z',
  size: 2 * 1024 * 1024,
  appVersion: null,
  users: 2,
  brews: 214,
  problem: null,
  ...changes,
});

const overview = (changes: Partial<BackupOverview> = {}): BackupOverview => ({
  backups: [],
  current: { users: 3, brews: 230 },
  destination: { freeBytes: 1000000, persistent: true },
  updateFailure: null,
  schedule: DEFAULT_BACKUP_SCHEDULE,
  running: null,
  lastBackup: null,
  lastRestore: null,
  ...changes,
});

function show(state: ReturnType<typeof useServerBackups>['state']) {
  const hook = { state, refresh: vi.fn().mockResolvedValue(undefined), expectRestore: vi.fn() };
  vi.mocked(useServerBackups).mockReturnValue(hook);
  const page = () => (
    <TooltipProvider>
      <ServerBackups onAccessDenied={vi.fn()} />
    </TooltipProvider>
  );
  const { rerender } = render(page());
  /** What the server answers next. */
  const answer = (next: typeof state) => {
    vi.mocked(useServerBackups).mockReturnValue({ ...hook, state: next });
    rerender(page());
  };
  return { ...hook, answer };
}

async function choose(made: string, item: string) {
  fireEvent.keyDown(
    screen.getByRole('button', { name: `Manage the backup from ${formatMoment(made)}` }),
    { key: 'Enter' },
  );
  return screen.findByRole('menuitem', { name: item });
}

beforeEach(() => vi.clearAllMocks());

describe('server backups', () => {
  it('shows the storage warning and starts a backup', async () => {
    const { refresh } = show({ status: 'ready', overview: overview() });
    expect(screen.getByText(/keep it somewhere safe/)).toBeInTheDocument();
    expect(screen.getByText('No backups yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    expect(serverBackups.create).toHaveBeenCalledWith();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('warns when backups would be lost with the container', () => {
    show({
      status: 'ready',
      overview: overview({
        destination: { freeBytes: 1, persistent: false },
      }),
    });
    expect(screen.getByText(/mount a volume at \/data\/backups/)).toBeInTheDocument();
  });

  it('lists backups with what they hold, and restores one once confirmed', async () => {
    const item = backup();
    const { expectRestore } = show({ status: 'ready', overview: overview({ backups: [item] }) });
    expect(
      screen.getByText(/^Made by hand · \d+ days ago · 2\.0 MB · 214 brews$/),
    ).toBeInTheDocument();

    fireEvent.click(await choose(item.createdAt, 'Restore'));
    const dialog = screen.getByRole('dialog', { name: 'Restore this backup?' });
    expect(dialog).toHaveTextContent(/This backup was made \d+ days ago/);
    expect(dialog).toHaveTextContent(
      'The 3 accounts and 230 brews here now make way for the backup’s 2 accounts and 214 brews.',
    );
    expect(serverBackups.restore).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await vi.waitFor(() => expect(expectRestore).toHaveBeenCalled());
    expect(serverBackups.restore).toHaveBeenCalledWith(item.name);
  });

  it('offers no restore of a backup this server cannot restore', async () => {
    const item = backup({
      problem: 'Made by a newer version of Dial. Update Dial to restore it.',
    });
    show({ status: 'ready', overview: overview({ backups: [item] }) });
    expect(screen.getByText(item.problem!)).toBeInTheDocument();
    expect(await choose(item.createdAt, 'Restore')).toHaveAttribute('data-disabled');
  });

  it('holds everything while a backup runs', () => {
    show({
      status: 'ready',
      overview: overview({
        backups: [backup()],
        running: { kind: 'backup', startedAt: '2026-10-01T03:04:05.000Z' },
      }),
    });
    expect(screen.getByRole('status')).toHaveTextContent('Backing up…');
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add a backup file' })).toBeDisabled();
  });

  it('says the server is restoring', () => {
    show({ status: 'restoring' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Dial is unavailable on every device until this finishes.',
    );
  });

  it('offers to try again when the server cannot be reached', () => {
    const { refresh } = show({ status: 'unavailable' });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('turns the daily schedule on in this device’s time zone', async () => {
    show({ status: 'ready', overview: overview() });
    fireEvent.click(screen.getByRole('switch', { name: 'Back up every day' }));
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    await vi.waitFor(() =>
      expect(serverBackups.saveSchedule).toHaveBeenCalledWith({
        ...DEFAULT_BACKUP_SCHEDULE,
        enabled: true,
        timeZone: zone,
      }),
    );
  });

  it('writes the daily time in the chosen format', () => {
    const schedule = { enabled: true, time: '15:30', timeZone: 'Pacific/Chatham', keep: 7 };
    writePreference(CLOCK_KEY, '12');
    show({ status: 'ready', overview: overview({ schedule }) });
    expect(screen.getByText(/^At 3:30\sPM, Pacific\/Chatham time$/)).toBeVisible();
    act(() => writePreference(CLOCK_KEY, '24'));
    expect(screen.getByText('At 15:30, Pacific/Chatham time')).toBeVisible();
    act(() => removePreference(CLOCK_KEY));
  });

  it('keeps the schedule’s time zone when only how many are kept changes', async () => {
    const schedule = { enabled: true, time: '03:00', timeZone: 'Pacific/Chatham', keep: 7 };
    show({ status: 'ready', overview: overview({ schedule }) });
    const keep = screen.getByRole('spinbutton', { name: 'Backups to keep' });
    fireEvent.change(keep, { target: { value: '9' } });
    fireEvent.blur(keep);
    await vi.waitFor(() =>
      expect(serverBackups.saveSchedule).toHaveBeenCalledWith({ ...schedule, keep: 9 }),
    );
  });

  it('keeps the time and its zone when the field is only passed through', async () => {
    const schedule = { enabled: true, time: '03:00', timeZone: 'Pacific/Chatham', keep: 7 };
    show({ status: 'ready', overview: overview({ schedule }) });
    fireEvent.focus(screen.getByLabelText('Backup time'));
    fireEvent.blur(screen.getByLabelText('Backup time'));
    expect(serverBackups.saveSchedule).not.toHaveBeenCalled();
  });

  it('keeps a change that is being saved when the server answers from before it', async () => {
    const schedule = { enabled: true, time: '03:00', timeZone: 'Pacific/Chatham', keep: 7 };
    let saved = () => {};
    vi.mocked(serverBackups.saveSchedule).mockReturnValueOnce(
      new Promise((resolve) => {
        saved = () => resolve({ ok: true } as never);
      }),
    );
    const { answer } = show({ status: 'ready', overview: overview({ schedule }) });
    const time = screen.getByLabelText('Backup time');
    fireEvent.change(time, { target: { value: '04:00' } });
    fireEvent.blur(time);
    await waitFor(() => expect(serverBackups.saveSchedule).toHaveBeenCalledTimes(1));
    answer({ status: 'ready', overview: overview({ schedule: { ...schedule } }) });
    const keep = screen.getByLabelText('Backups to keep');
    fireEvent.change(keep, { target: { value: '9' } });
    fireEvent.blur(keep);
    // The second waits for the first, and has its change too.
    expect(serverBackups.saveSchedule).toHaveBeenCalledTimes(1);
    saved();
    await waitFor(() =>
      expect(serverBackups.saveSchedule).toHaveBeenLastCalledWith(
        expect.objectContaining({ time: '04:00', keep: 9 }),
      ),
    );
  });

  it('keeps what is being typed when a save before it is done', async () => {
    const schedule = { enabled: false, time: '03:00', timeZone: 'UTC', keep: 7 };
    // As the hook has it: its answer is on its way to the page when `refresh` is done.
    vi.mocked(useServerBackups).mockImplementation(() => {
      const [state, setState] = useState(overview({ schedule }));
      return {
        state: { status: 'ready', overview: state },
        refresh: async () => setState(overview({ schedule: { ...schedule, enabled: true } })),
        expectRestore: vi.fn(),
      };
    });
    render(
      <TooltipProvider>
        <ServerBackups onAccessDenied={vi.fn()} />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Back up every day' }));
    const keep = screen.getByLabelText('Backups to keep');
    fireEvent.change(keep, { target: { value: '9' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(keep).toBeInTheDocument();
    expect(keep).toHaveValue(9);
  });

  it('says when the last update had no backup, until there is one', () => {
    const updateFailure = {
      at: '2026-10-01T03:04:05.000Z',
      reason: 'There is not enough free space for this backup.',
    };
    show({ status: 'ready', overview: overview({ updateFailure }) });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /was made without a backup\. There is not enough free space for this backup\. Make one now\./,
    );
  });
});
