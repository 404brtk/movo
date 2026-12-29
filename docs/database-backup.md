# Database backup

When a new version of Movo has to update the structure of an existing library, it first saves a compact snapshot of the database as `app.sqlite.backup` in the data directory (`~/.movo`, `MOVO_DATA_DIR`, or `/data/library` in Docker). One snapshot covers all pending migrations. A new library, or a start without pending migrations, does not create one.

Movo writes the snapshot to `app.sqlite.backup.tmp`, checks its integrity and references between records, and only then replaces the previous backup. If any of these steps fails, for example because the disk is full, Movo does not start or change the database structure, and the previous backup stays. Migrations run in one transaction, so a failed migration leaves the library as it was. The next start takes the snapshot again from that unchanged library, including anything an older version saved in the meantime.

After replacing the backup, Movo flushes the data directory to disk on Linux and macOS (skipping only file systems that report directory flushing unsupported), and flushes the renamed `app.sqlite.backup` handle on Windows (`FlushFileBuffers`, since Node cannot flush a directory handle without volume-level privileges). If that flush fails, Movo does not start or change the database structure, and the new backup has already replaced the previous one. On all platforms, the disk and file system still govern how strong power-loss protection is; on Windows, a sudden power loss during the update can still leave the previous backup or `app.sqlite.backup.tmp` next to an updated library if the directory index was not yet flushed.

## What it contains

The backup holds everything in `app.sqlite`: titles, transcripts, chats, settings and jobs. It does not hold recordings, media tools or models.

**API keys are in the backup as plain text**, as they are in `app.sqlite`. Keys, transcripts and chats that you delete later stay in the backup until the next migration replaces it. To remove them sooner, delete `app.sqlite.backup`. Do not attach the file to a bug report. If it was shared, revoke the keys at their providers.

Only the latest snapshot is kept, and it is on the same disk as the library. It does not replace a regular backup of the whole data directory.

## Restoring

Restoring returns the database to its state before the update. Changes made since then are lost: recordings added later stay in `media/` but are not listed, and recordings deleted later are listed without a playable copy.

1. Quit Movo completely, including from the tray. In Docker, run `docker compose down` without `--volumes`.
2. Copy the whole data directory to a safe place. A later migration replaces the backup, and startup can permanently remove a file whose deletion was interrupted if the restored database does not list its recording.
3. Move `app.sqlite`, `app.sqlite-wal` and `app.sqlite-shm`, those that exist, to another folder. Move them together: a leftover `-wal` file can damage the restored database, and it can hold recent changes of the old one.
4. Copy `app.sqlite.backup` to `app.sqlite` in the data directory. In Docker, keep the owner and permissions of the original file.
5. Consider what will resume. The restored database can contain jobs that were queued before the update, even if you cancelled them since, and connections you removed. Queued translations and corrections start by themselves and can send transcripts to a cloud provider at your cost. To prevent this, disconnect from the internet or revoke the keys at their providers first, then cancel the jobs you do not want.
6. Start Movo. The version that made the backup applies its migrations again. To keep using the old structure, install the earlier version before starting.

Once the library works, delete the copies you made; they contain the same API keys.
