# Database backup

When a new version of Movo has to update the structure of an existing library, it first saves a compact snapshot of the database as `app.sqlite.backup` in the data directory (`~/.movo`, `MOVO_DATA_DIR`, or `/data/library` in Docker). One snapshot covers all pending migrations. A new library, or a start without pending migrations, does not create one.

Movo writes the snapshot to `app.sqlite.backup.tmp`, checks its integrity and references between records, and only then replaces the previous backup. If any of these steps fails, for example because the disk is full, Movo does not start or change the database structure, and the previous backup stays. Migrations run in one transaction, so a failed migration leaves the library as it was. The next start takes the snapshot again from that unchanged library, including anything an older version saved in the meantime.

On Linux and macOS, Movo also flushes the data directory to disk after replacing the backup, which makes it unlikely that a power loss during the update loses the new file name; the disk and file system decide how strong that protection is. If that flush fails, Movo does not start or change the database structure, but the new backup has already replaced the previous one. File systems that do not support flushing a directory skip this step. So does Windows, where Movo has no documented way to do it: the contents of the backup are flushed, but after a power loss during the update the previous backup, or only `app.sqlite.backup.tmp`, could be left next to an updated library.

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
