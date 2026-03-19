import { openSync, writeSync, closeSync } from 'fs';
import type { RecordingHeader, RecordingEvent } from '@replay/core';

/**
 * Writes recording data as NDJSON (newline-delimited JSON).
 * Uses synchronous writes to guarantee line integrity.
 */
export class RecordingWriter {
  private fd: number;
  private headerWritten = false;

  constructor(outputPath: string) {
    this.fd = openSync(outputPath, 'w');
  }

  writeHeader(header: RecordingHeader): void {
    writeSync(this.fd, JSON.stringify(header) + '\n');
    this.headerWritten = true;
  }

  writeEvent(event: RecordingEvent): void {
    if (!this.headerWritten) {
      throw new Error('Header must be written before events');
    }
    writeSync(this.fd, JSON.stringify(event) + '\n');
  }

  writeEvents(events: RecordingEvent[]): void {
    if (events.length === 0) return;
    if (!this.headerWritten) {
      throw new Error('Header must be written before events');
    }
    let batch = '';
    for (const event of events) {
      batch += JSON.stringify(event) + '\n';
    }
    writeSync(this.fd, batch);
  }

  finalize(): Promise<void> {
    closeSync(this.fd);
    return Promise.resolve();
  }
}
