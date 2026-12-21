import { spawn, ChildProcessByStdio } from 'node:child_process';
import type { Writable, Readable } from 'node:stream';

export type DndChangeListener = (active: boolean) => void;

// Uses a single lazy hidden PowerShell helper to call ntdll.dll!NtQueryWnfStateData
// for WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED (0 = Off, 1 = Priority Only, 2 = Alarms Only).
// Zero processes or timers exist when dndSyncEnabled is false.
const WNF_WORKER_SCRIPT = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SipDndProbe {
  [DllImport("ntdll.dll")]
  private static extern uint NtQueryWnfStateData(
    uint[] stateName, IntPtr typeId, IntPtr explicitScope,
    out uint changeStamp, byte[] buffer, ref uint bufferSize);
  public static int Query() {
    uint[] state = new uint[] { 0xA3BF1C75u, 0x0D83063Eu };
    uint stamp = 0;
    uint size = 4;
    byte[] buf = new byte[4];
    uint status = NtQueryWnfStateData(state, IntPtr.Zero, IntPtr.Zero, out stamp, buf, ref size);
    if (status != 0 || size < 4) return -1;
    return BitConverter.ToInt32(buf, 0);
  }
}
'@
while ($null -ne [Console]::In.ReadLine()) {
  try {
    [Console]::Out.WriteLine([SipDndProbe]::Query())
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine(-1)
    [Console]::Out.Flush()
  }
}
`;

export class DndWatcher {
  private enabled = false;
  private active = false;
  private disposed = false;
  private warned = false;
  private timer: NodeJS.Timeout | null = null;
  private worker: ChildProcessByStdio<Writable, Readable, null> | null = null;
  private stdoutBuf = '';
  private inflight = false;
  private generation = 0;

  constructor(private readonly onChange: DndChangeListener, private readonly pollMs = 20_000) {}

  get isActive(): boolean {
    return this.active;
  }

  setEnabled(next: boolean): void {
    if (this.disposed || this.enabled === next) return;
    this.enabled = next;
    this.generation++;
    if (!next) {
      this.stopWorker();
      this.clearTimer();
      this.setActive(false);
      return;
    }
    this.warned = false;
    this.pollNow();
    this.clearTimer();
    this.timer = setInterval(() => this.pollNow(), this.pollMs);
  }

  pollNow(): void {
    if (!this.enabled || this.disposed || this.inflight) return;
    if (process.platform !== 'win32') return;
    const worker = this.ensureWorker();
    if (!worker) return;
    this.inflight = true;
    try {
      worker.stdin.write('\n');
    } catch {
      this.handleFailure('无法向勿扰检测进程发送查询');
    }
  }

  dispose(): void {
    this.disposed = true;
    this.enabled = false;
    this.generation++;
    this.clearTimer();
    this.stopWorker();
    this.active = false;
  }

  private setActive(value: boolean): void {
    if (this.active === value) return;
    this.active = value;
    this.onChange(value);
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private stopWorker(): void {
    this.inflight = false;
    this.stdoutBuf = '';
    const w = this.worker;
    this.worker = null;
    if (!w) return;
    try {
      w.stdin.end();
    } catch {
      // ignore
    }
    try {
      w.kill();
    } catch {
      // ignore
    }
  }

  private handleFailure(reason: string): void {
    if (!this.warned) {
      this.warned = true;
      console.warn('[DndWatcher] 勿扰状态检测已降级:', reason);
    }
    this.stopWorker();
    this.setActive(false);
  }

  private ensureWorker(): ChildProcessByStdio<Writable, Readable, null> | null {
    if (this.worker && !this.worker.killed) return this.worker;
    const gen = this.generation;
    try {
      const encoded = Buffer.from(WNF_WORKER_SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        {
          stdio: ['pipe', 'pipe', 'ignore'],
          windowsHide: true,
        }
      );
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        if (gen !== this.generation || !this.enabled || this.disposed) return;
        this.stdoutBuf += chunk;
        const lines = this.stdoutBuf.split(/\r?\n/);
        this.stdoutBuf = lines.pop() ?? '';
        for (const raw of lines) {
          const trimmed = raw.trim();
          if (!trimmed) continue;
          this.inflight = false;
          const code = Number(trimmed);
          if (!Number.isInteger(code) || code < 0) {
            if (!this.warned) {
              this.warned = true;
              console.warn('[DndWatcher] Focus Assist 返回未知状态，已保持正常提醒:', trimmed);
            }
            this.setActive(false);
            continue;
          }
          // 1 = Priority Only, 2 = Alarms Only
          this.setActive(code === 1 || code === 2);
        }
      });
      child.on('error', (err) => {
        if (gen !== this.generation) return;
        this.handleFailure(String(err));
      });
      child.on('exit', () => {
        if (gen !== this.generation) return;
        this.inflight = false;
        this.worker = null;
      });
      this.worker = child;
      return child;
    } catch (err) {
      this.handleFailure(String(err));
      return null;
    }
  }
}
