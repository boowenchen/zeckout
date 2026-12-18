import fs from 'node:fs';
import path from 'node:path';
import type { SignedReleasePayload } from './types.js';

export interface WatcherStateStore {
  loadSignedReleases(): Map<string, SignedReleasePayload>;
  saveSignedRelease(orderKey: string, release: SignedReleasePayload): void;
}

interface SerializedSignedRelease {
  orderId: SignedReleasePayload['orderId'];
  paymentRef: SignedReleasePayload['paymentRef'];
  validUntil: string;
  signature: SignedReleasePayload['signature'];
  signer: SignedReleasePayload['signer'];
  chainId: number;
  verifyingContract: SignedReleasePayload['verifyingContract'];
  verifiedBlockHeight: number;
}

interface PersistedStateFile {
  version: 1;
  signedOrders: Record<string, SerializedSignedRelease>;
}

/**
 * Atomic JSON file store for watcher signed-release state (ZK-RT-06).
 * Writes to a sibling temporary file, fsyncs, and atomically renames over the target path
 * so crash/restart never corrupts or loses previously signed release records.
 */
export class FileWatcherStateStore implements WatcherStateStore {
  private readonly filePath: string;
  private cache = new Map<string, SignedReleasePayload>();

  constructor(filePath: string) {
    this.filePath = filePath;
    this.cache = this.readFromDisk();
  }

  loadSignedReleases(): Map<string, SignedReleasePayload> {
    return new Map(this.cache);
  }

  saveSignedRelease(orderKey: string, release: SignedReleasePayload): void {
    this.cache.set(orderKey.toLowerCase(), release);
    this.writeAtomically();
  }

  private readFromDisk(): Map<string, SignedReleasePayload> {
    const out = new Map<string, SignedReleasePayload>();
    if (!fs.existsSync(this.filePath)) {
      return out;
    }
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) return out;
    const parsed = JSON.parse(raw) as PersistedStateFile;
    if (parsed.version !== 1 || !parsed.signedOrders) {
      throw new Error(`Unsupported watcher state file format in ${this.filePath}`);
    }
    for (const [key, item] of Object.entries(parsed.signedOrders)) {
      out.set(key.toLowerCase(), {
        ...item,
        validUntil: BigInt(item.validUntil),
      });
    }
    return out;
  }

  private writeAtomically(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });

    const serialized: PersistedStateFile = {
      version: 1,
      signedOrders: {},
    };
    for (const [key, item] of this.cache.entries()) {
      serialized.signedOrders[key] = {
        ...item,
        validUntil: item.validUntil.toString(),
      };
    }

    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify(serialized, null, 2);
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, payload, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, this.filePath);
  }
}
