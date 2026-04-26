#!/usr/bin/env bun
import { consola } from 'consola';
import { join } from 'path';
import { Database } from '../core/database';
import { Migrator } from './migrator';
import { loadSchemas } from './schema-loader';

interface CliOptions {
    schema?: string;
    database?: string;
    migrations?: string;
    dryRun: boolean;
    rollback?: string;
    list: boolean;
    description?: string;
    current: boolean;
    status: boolean;
}

function parseArgs(args: string[]): CliOptions {
    const options: CliOptions = {
        dryRun: false,
        list: false,
        current: false,
        status: false
    };

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        const nextArg = args[i + 1];

        switch (arg) {
            case '--schema':
            case '-s':
                options.schema = nextArg;
                i++;
                break;
            case '--database':
            case '-d':
                options.database = nextArg;
                i++;
                break;
            case '--migrations':
            case '-m':
                options.migrations = nextArg;
                i++;
                break;
            case '--dry-run':
            case '-n':
                options.dryRun = true;
                break;
            case '--rollback':
            case '-r':
                options.rollback = nextArg;
                i++;
                break;
            case '--list':
            case '-l':
                options.list = true;
                break;
            case '--description':
            case '--desc':
                options.description = nextArg;
                i++;
                break;
            case '--current':
            case '-c':
                options.current = true;
                break;
            case '--status':
                options.status = true;
                break;
        }
    }

    return options;
}

function printHelp() {
    consola.info('Usage: noquel-migrate [options]');
    console.log('\nOptions:');
    console.log('  --schema, -s <file>      Schema definition file (required for migrations)');
    console.log('  --database, -d <file>    Database file (required for migrations)');
    console.log('  --migrations, -m <dir>   Migrations directory (required for migrations)');
    console.log('  --dry-run, -n            Show migration plan without applying changes');
    console.log('  --rollback, -r <ver>     Rollback to specific version');
    console.log('  --list, -l               List all migration versions');
    console.log('  --current, -c            Show current schema version');
    console.log('  --status                 Show database migration status');
    console.log('  --description, --desc    Add description for the migration');
    console.log('\nExamples:');
    console.log('  # Apply migrations:');
    console.log('  noquel-migrate -s schema.ts -d app.noquel -m ./migrations');
    console.log('\n  # List all versions:');
    console.log('  noquel-migrate -d app.noquel -m ./migrations --list');
    console.log('\n  # Rollback to specific version:');
    console.log('  noquel-migrate -d app.noquel -m ./migrations --rollback 20240305123456');
    console.log('\n  # Show current version:');
    console.log('  noquel-migrate -d app.noquel -m ./migrations --current');
    process.exit(1);
}

async function main() {
    const args = parseArgs(process.argv.slice(2));

    // Check if we need database and migrations path
    if ((!args.database || !args.migrations) && !process.env.NOQUEL_CONFIG) {
        consola.error('Error: Database and migrations path are required.\n\tEither provide --database and --migrations options\n\tor set NOQUEL_CONFIG environment variable pointing to a config file.');
        printHelp();
    }

    // Load config from environment if available
    if (process.env.NOQUEL_CONFIG) {
        const configPath = process.env.NOQUEL_CONFIG;
        try {
            const config = JSON.parse(await Bun.file(configPath).text());
            args.database = args.database || config.database;
            args.migrations = args.migrations || config.migrations;
            args.schema = args.schema || config.schema;
        } catch (error) {
            consola.error('Error loading config file:', error);
            process.exit(1);
        }
    }

    const dbPath = join(process.cwd(), args.database!);
    const migrationsPath = join(process.cwd(), args.migrations!);

    const db = new Database(dbPath);
    await db.init();

    const migrator = new Migrator(db, migrationsPath);

    // Handle version management commands
    if (args.current) {
        const currentVersion = migrator.getCurrentVersion();
        if (currentVersion) {
            consola.info('Current version:', currentVersion);
            const history = migrator.getVersionHistory();
            const current = history.find(v => v.version === currentVersion);
            if (current) {
                consola.info('Applied at:', new Date(current.timestamp).toLocaleString());
                consola.info('Description:', current.description);
            }
        } else {
            consola.info('No migrations applied yet');
        }
        process.exit(0);
    }

    if (args.list) {
        const history = migrator.getVersionHistory();
        if (history.length === 0) {
            consola.info('No migrations found');
            process.exit(0);
        }

        consola.info('\nMigration History:');
        consola.info('==================\n');
        for (const version of history) {
            const isCurrent = version.version === migrator.getCurrentVersion();
            consola.info(`Version: ${version.version}${isCurrent ? ' (current)' : ''}`);
            consola.info(`Applied at: ${new Date(version.timestamp).toLocaleString()}`);
            consola.info(`Description: ${version.description}`);
            if (version.previousVersion) {
                consola.info(`Previous Version: ${version.previousVersion}`);
            }
            consola.info('------------------\n');
        }
        process.exit(0);
    }

    if (args.status) {
        const currentVersion = migrator.getCurrentVersion();
        const history = migrator.getVersionHistory();

        consola.info('\nDatabase Migration Status:');
        consola.info('========================\n');
        consola.info(`Current Version: ${currentVersion || 'No migrations applied'}`);
        consola.info(`Total Migrations: ${history.length}`);

        if (args.schema) {
            try {
                const currentTables = await db.getTables();
                const isIntact = await migrator.verifySchemaIntegrity(currentTables);
                consola.info(`Schema Integrity: ${isIntact ? 'Valid' : 'Modified outside migrations'}`);
            } catch (error) {
                consola.info('Schema Integrity: Unable to verify (schema load failed)');
            }
        }

        if (history.length > 0) {
            consola.info('\nLast 5 Migrations:');
            for (const version of history.slice(0, 5)) {
                consola.info(`- ${version.version} (${new Date(version.timestamp).toLocaleString()})`);
                consola.info(`  ${version.description}`);
            }
        }

        process.exit(0);
    }

    if (args.rollback) {
        if (!await migrator.verifySchemaIntegrity(await db.getTables())) {
            consola.error('Error: Schema has been modified outside of migrations.');
            consola.error('Cannot safely perform rollback.');
            process.exit(1);
        }

        consola.info(`Rolling back to version: ${args.rollback}`);
        const result = await migrator.rollbackToVersion(args.rollback);

        if (!result.success) {
            consola.error('Rollback failed:', result.error?.message);
            if (result.rollbackNeeded) {
                consola.error('Note: Partial changes were rolled back automatically');
            }
            process.exit(1);
        }

        consola.success('Rollback completed successfully!');
        process.exit(0);
    }

    // Regular migration
    if (!args.schema) {
        consola.error('Error: Schema file is required for migrations');
        printHelp();
    }

    try {
        const targetTables = await loadSchemas(join(process.cwd(), args.schema!));

        if (args.dryRun) {
            consola.info('\nDry Run - Migration Plan:');
            consola.info('========================\n');
            const currentVersion = migrator.getCurrentVersion();
            consola.info(`Current version: ${currentVersion || 'None'}\n`);

            const plan = await migrator.migrate(targetTables);

            if (!plan.success) {
                consola.error('Migration plan failed:', plan.error?.message);
                process.exit(1);
            }

            consola.info('Operations to be performed:');
            for (const op of plan.appliedOperations) {
                consola.info(`- ${op.type} on table ${op.table}`);
                if (op.type !== 'dropTable' && op.type !== 'createTable') {
                    consola.info(`  Details: ${JSON.stringify(op.details)}`);
                }
            }
        } else {
            const result = await migrator.migrate(targetTables);

            if (!result.success) {
                consola.error('Migration failed:', result.error?.message);
                if (result.rollbackNeeded) {
                    consola.error('Rollback was attempted. Please check the database state.');
                }
                process.exit(1);
            }

            consola.success('Migration completed successfully!');
            consola.info(`Current version: ${migrator.getCurrentVersion()}`);
        }
    } catch (error) {
        consola.error('Error:', error instanceof Error ? error.message : error);
        process.exit(1);
    }
}

main().catch(error => {
    consola.error('Unhandled error:', error);
    process.exit(1);
});