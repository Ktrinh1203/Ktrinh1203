import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  assertSafeTargetDatabase,
  createImmutableJsonBackup,
  executeJsonToPgMigration,
} from './lib/json-migration.lib.js';

function loadEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) return;
  for (const candidate of [path.resolve('.env'), path.resolve('server/.env')]) {
    if (fs.existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

function defaultStateFile(filename: string): string {
  const dir = fs.existsSync(path.resolve('server/storage/state'))
    ? path.resolve('server/storage/state')
    : path.resolve('storage/state');
  return path.join(dir, filename);
}

function parseArgs(argv: string[]) {
  let dryRun = false;
  let confirmDb: string | undefined;
  let backupDir: string | undefined;
  let reportDir: string | undefined;
  let eegFile = defaultStateFile('eeg_datasets.json');
  let communitiesFile = defaultStateFile('communities.json');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--confirm-db') {
      confirmDb = argv[++i];
    } else if (arg.startsWith('--confirm-db=')) {
      confirmDb = arg.slice('--confirm-db='.length);
    } else if (arg === '--backup-dir') {
      backupDir = argv[++i];
    } else if (arg.startsWith('--backup-dir=')) {
      backupDir = arg.slice('--backup-dir='.length);
    } else if (arg === '--report-dir') {
      reportDir = argv[++i];
    } else if (arg.startsWith('--report-dir=')) {
      reportDir = arg.slice('--report-dir='.length);
    } else if (arg === '--eeg-file') {
      const val = argv[++i];
      if (val) eegFile = val;
    } else if (arg.startsWith('--eeg-file=')) {
      eegFile = arg.slice('--eeg-file='.length);
    } else if (arg === '--communities-file') {
      const val = argv[++i];
      if (val) communitiesFile = val;
    } else if (arg.startsWith('--communities-file=')) {
      communitiesFile = arg.slice('--communities-file='.length);
    } else {
      throw new Error(`UNKNOWN_ARGUMENT: Unsupported flag "${arg}"`);
    }
  }

  return { dryRun, confirmDb, backupDir, reportDir, eegFile, communitiesFile };
}

async function main(): Promise<void> {
  loadEnvIfNeeded();
  const args = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('MISSING_DATABASE_URL: DATABASE_URL environment variable is required');
  }

  // CLI NEVER passes allowTestDbForUnitTests
  assertSafeTargetDatabase({
    databaseUrl,
    dryRun: args.dryRun,
    confirmDb: args.confirmDb,
  });

  const backupManifest = args.backupDir
    ? createImmutableJsonBackup({
        eegFilePath: args.eegFile,
        communitiesFilePath: args.communitiesFile,
        backupDir: args.backupDir,
      })
    : null;

  const prisma = new PrismaClient();
  try {
    const report = await executeJsonToPgMigration({
      prisma,
      databaseUrl,
      dryRun: args.dryRun,
      confirmDb: args.confirmDb,
      eegFilePath: args.eegFile,
      communitiesFilePath: args.communitiesFile,
    });

    if (args.reportDir) {
      const resolvedReportDir = path.resolve(args.reportDir);
      fs.mkdirSync(resolvedReportDir, { recursive: true });
      fs.writeFileSync(
        path.join(resolvedReportDir, 'migration_report.json'),
        `${JSON.stringify(report, null, 2)}\n`,
        'utf8',
      );
      fs.writeFileSync(
        path.join(resolvedReportDir, 'quarantine_report.json'),
        `${JSON.stringify(
          {
            executedAt: report.executedAt,
            targetDatabaseName: report.targetDatabaseName,
            dryRun: report.dryRun,
            quarantineCount: report.quarantine.length,
            warningCount: report.warnings.length,
            quarantine: report.quarantine,
            warnings: report.warnings,
            crossTableOrphanDatasetIds: report.crossTableOrphanDatasetIds,
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
    }

    const summary = {
      status: 'OK',
      targetDatabaseName: report.targetDatabaseName,
      dryRun: report.dryRun,
      policyVersionCode: report.policyVersionCode,
      backupCreated: Boolean(backupManifest),
      counts: report.counts,
      deduplicatedMemberRefs: report.deduplicatedMemberRefs,
      quarantineCount: report.quarantine.length,
      warningCount: report.warnings.length,
      crossTableOrphanCount: report.crossTableOrphanDatasetIds.length,
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : 'Migration failed with unknown error';
  console.error(JSON.stringify({ status: 'ERROR', error: message }));
  process.exit(1);
});
