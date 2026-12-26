import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  assertSafeTargetDatabase,
  exportPgToJsonAndValidate,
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
  let outputDir: string | undefined;
  let eegFile = defaultStateFile('eeg_datasets.json');
  let communitiesFile = defaultStateFile('communities.json');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === '--output-dir') {
      outputDir = argv[++i];
    } else if (arg.startsWith('--output-dir=')) {
      outputDir = arg.slice('--output-dir='.length);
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

  if (!outputDir) {
    throw new Error('MISSING_OUTPUT_DIR: --output-dir <dir> is required');
  }

  return { outputDir, eegFile, communitiesFile };
}

async function main(): Promise<void> {
  loadEnvIfNeeded();
  const args = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('MISSING_DATABASE_URL: DATABASE_URL environment variable is required');
  }

  // CLI NEVER passes allowTestDbForUnitTests (refuses both pbl4_web and pbl4_web_test)
  assertSafeTargetDatabase({
    databaseUrl,
    dryRun: true,
  });

  const prisma = new PrismaClient();
  try {
    const report = await exportPgToJsonAndValidate({
      prisma,
      databaseUrl,
      outputDir: args.outputDir,
      eegFilePath: args.eegFile,
      communitiesFilePath: args.communitiesFile,
    });

    console.log(
      JSON.stringify(
        {
          targetDatabaseName: report.targetDatabaseName,
          exactSemanticParity: report.exactSemanticParity,
          diffCount: report.diffs.length,
          exportedCounts: report.exportedCounts,
          outputFiles: report.outputFiles,
        },
        null,
        2,
      ),
    );

    process.exitCode = report.exactSemanticParity ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : 'Rollback export failed with unknown error';
  console.error(JSON.stringify({ exactSemanticParity: false, error: message }));
  process.exit(1);
});
