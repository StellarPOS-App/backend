import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { config } from '@/config/config';
import { getDb } from '@/utils/database';
import { logger } from '@/utils/logger';

const PREFIX = 'stellarpos-';

/**
 * Writes a consistent snapshot of the live database to `dir`. Prefers the
 * node:sqlite online backup() API when available because it copies pages
 * without the shared lock that VACUUM INTO holds for the full snapshot.
 * Falls back to VACUUM INTO for runtimes without backup(). Returns the backup
 * path. Keeps only the newest `keep` backups in that folder.
 */
export async function backupDatabase(dir = config.backup.dir, keep = config.backup.keep): Promise<string> {
  mkdirSync(dir, { recursive: true });
  // Free space before writing: on a full disk the new backup and the cleanup
  // after it would both fail. Keep one slot free for the new file.
  pruneBackups(dir, Math.max(keep - 1, 1));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `${PREFIX}${stamp}.db`);
  const db = getDb() as unknown as { backup?: (path: string) => unknown; prepare: (sql: string) => { run: (...args: unknown[]) => unknown } };
  if (typeof db.backup === 'function') {
    await Promise.resolve(db.backup(file));
  } else {
    // VACUUM INTO is safe and consistent but may hold a shared lock for the
    // duration of the copy; used only when online backup() is unavailable.
    db.prepare('VACUUM INTO ?').run(file);
  }
  pruneBackups(dir, keep);
  return file;
}

export function pruneBackups(dir: string, keep: number): string[] {
  const backups = readdirSync(dir)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
    .map((name) => {
      try {
        return { name, mtimeMs: statSync(join(dir, name)).mtimeMs };
      } catch {
        return { name, mtimeMs: 0 };
      }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .map((entry) => entry.name);
  const removed = backups.slice(Math.max(keep, 1));
  for (const f of removed) rmSync(join(dir, basename(f)));
  return removed;
}

let timer: NodeJS.Timeout | null = null;

/** Backs up every BACKUP_INTERVAL_HOURS (0 disables). */
export function startBackupSchedule(): void {
  const hours = config.backup.intervalHours;
  if (!hours || config.database.path === ':memory:') return;
  timer = setInterval(() => {
    void (async () => {
      try {
        logger.info(`Database backed up to ${await backupDatabase()}`);
      } catch (err) {
        logger.error(`Database backup failed: ${(err as Error).message}`);
      }
    })();
  }, hours * 60 * 60 * 1000);
  timer.unref();
  logger.info(`Backing up the database every ${hours}h to ${config.backup.dir}`);
}

export function stopBackupSchedule(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
