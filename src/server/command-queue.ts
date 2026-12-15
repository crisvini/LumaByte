export interface QueuedCommand<T> {
  readonly commandId: string;
  readonly value: T;
  readonly coalesceKey?: string;
}

export interface DeviceCommandQueueOptions<T> {
  readonly intervalMs: number;
  readonly canSend: () => boolean;
  readonly execute: (command: QueuedCommand<T>) => Promise<void>;
  readonly onSuperseded: (commandId: string) => void;
  readonly onUnavailable: (commandId: string) => void;
}

export class DeviceCommandQueue<T> {
  private readonly queued: QueuedCommand<T>[] = [];
  private lastSentAt: number | undefined;
  private running = false;
  private closed = false;

  constructor(private readonly options: DeviceCommandQueueOptions<T>) {}

  enqueue(command: QueuedCommand<T>): void {
    if (this.closed || !this.options.canSend()) {
      this.options.onUnavailable(command.commandId);
      return;
    }

    const tail = this.queued.at(-1);
    if (command.coalesceKey !== undefined && tail?.coalesceKey === command.coalesceKey) {
      this.queued[this.queued.length - 1] = command;
      this.options.onSuperseded(tail.commandId);
    } else {
      this.queued.push(command);
    }
    void this.process();
  }

  markUnavailable(): void {
    this.dropQueued();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dropQueued();
  }

  private dropQueued(): void {
    for (const command of this.queued.splice(0)) this.options.onUnavailable(command.commandId);
  }

  private async process(): Promise<void> {
    if (this.running || this.closed) return;
    this.running = true;
    try {
      while (this.queued.length > 0 && !this.closed) {
        if (!this.options.canSend()) {
          this.dropQueued();
          break;
        }

        const delayMs = this.lastSentAt === undefined
          ? 0
          : Math.max(0, this.lastSentAt + this.options.intervalMs - Date.now());
        if (delayMs > 0) {
          await new Promise<void>(resolve => {
            const timer = setTimeout(resolve, delayMs);
            timer.unref();
          });
        }
        if (this.closed) break;
        if (!this.options.canSend()) {
          this.dropQueued();
          break;
        }

        const command = this.queued.shift();
        if (!command) continue;
        this.lastSentAt = Date.now();
        await this.options.execute(command).catch(() => undefined);
      }
    } finally {
      this.running = false;
      if (this.queued.length > 0 && !this.closed) void this.process();
    }
  }
}
