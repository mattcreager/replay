import { readFileSync, writeFileSync } from 'fs';
import type { RecordingHeader, RecordingEvent } from '@replay/core';

export interface TimedEvent {
  time: number;
  type: string;
  data: any;
}

/**
 * A mutable recording — the central data structure for editing.
 */
export class Recording {
  header: RecordingHeader;
  events: TimedEvent[];

  constructor(header: RecordingHeader, events: TimedEvent[]) {
    this.header = header;
    this.events = events;
  }

  static load(ndjson: string): Recording {
    const lines = ndjson.trim().split('\n');
    if (lines.length === 0) throw new Error('Empty recording');

    const header = JSON.parse(lines[0]) as RecordingHeader;
    const events: TimedEvent[] = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      try {
        const ev = JSON.parse(line) as RecordingEvent;
        events.push({ time: ev[0], type: ev[1] as string, data: ev[2] });
      } catch {
        // skip corrupted lines
      }
    }

    return new Recording(header, events);
  }

  static loadFile(path: string): Recording {
    return Recording.load(readFileSync(path, 'utf8'));
  }

  serialize(): string {
    const lines = [JSON.stringify(this.header)];
    for (const ev of this.events) {
      lines.push(JSON.stringify([ev.time, ev.type, ev.data]));
    }
    return lines.join('\n') + '\n';
  }

  save(path: string): void {
    writeFileSync(path, this.serialize());
  }

  get duration(): number {
    return this.events.length > 0 ? this.events[this.events.length - 1].time : 0;
  }

  get outputEvents(): TimedEvent[] {
    return this.events.filter(ev => ev.type === 'o');
  }

  get titleEvents(): TimedEvent[] {
    return this.events.filter(ev => ev.type === 'title');
  }
}
