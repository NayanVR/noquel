#!/usr/bin/env bun
import { consola } from 'consola';
import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadSchemas } from '../cli/schema-loader';
import { Database } from '../core/database';

const TEST_DB = 'test.noquel';

async function cleanupDb() {
    if (existsSync(TEST_DB)) {
        await unlink(TEST_DB);
    }
}

async function runMigration(schemaPath: string, dryRun: boolean = false) {
    try {
        // Initialize database
        const db = new Database(TEST_DB);
        await db.init();

        // Load current schema
        const currentTables = await db.getTables();

        // Load new schema
        const newTables = await loadSchemas(resolve(schemaPath));

        // Prepare migration context
        const context = {
            currentTables: new Map(Object.entries(currentTables)),
            newTables: new Map(Object.entries(newTables)),
        };

        // Analyze changes
        const changes = [];

        // Find tables to create
        for (const [tableName, tableDef] of context.newTables) {
            if (!context.currentTables.has(tableName)) {
                changes.push({
                    type: 'add_table',
                    description: `Create table: ${tableName}`,
                    details: { definition: tableDef },
                });
                continue;
            }

            // Check for schema changes
            const currentTable = context.currentTables.get(tableName)!;
            const schemaChanges = compareSchemas(currentTable, tableDef);
            changes.push(...schemaChanges);
        }

        // Find tables to drop
        for (const tableName of context.currentTables.keys()) {
            if (!context.newTables.has(tableName)) {
                changes.push({
                    type: 'drop_table',
                    description: `Drop table: ${tableName}`,
                    details: { name: tableName },
                });
            }
        }

        if (changes.length === 0) {
            consola.info('No changes needed. Database schema is up to date.');
            await db.close();
            return;
        }

        // Print migration plan
        consola.info('\nMigration Plan:');
        for (const change of changes) {
            consola.info(`  - ${change.description}`);
        }

        if (dryRun) {
            consola.info('\nDry run completed. No changes were made.');
            await db.close();
            return;
        }

        // Apply changes
        consola.info('\nApplying changes...');
        for (const change of changes) {
            switch (change.type) {
                case 'add_table':
                    await db.createTable(change.details.definition);
                    break;
                case 'drop_table':
                    await db.dropTable(change.details.name);
                    break;
                case 'add_column':
                    await db.addColumn(change.details.tableName, change.details.name, change.details.definition);
                    break;
                case 'drop_column':
                    await db.dropColumn(change.details.tableName, change.details.name);
                    break;
                case 'modify_column':
                    await db.modifyColumn(change.details.tableName, change.details.name, change.details.newDef);
                    break;
                case 'add_index':
                    await db.createIndex(change.details.tableName, change.details.definition);
                    break;
                case 'drop_index':
                    await db.dropIndex(change.details.tableName, change.details.name);
                    break;
            }
        }

        consola.success('Migration completed successfully!');
        await db.close();
    } catch (error) {
        consola.error('Migration failed:', error);
        throw error;
    }
}

function compareSchemas(current: any, updated: any): any[] {
    const changes: any[] = [];

    // Check columns
    for (const [colName, colDef] of Object.entries(updated.columns)) {
        if (!current.columns[colName]) {
            changes.push({
                type: 'add_column',
                description: `Add column ${colName}`,
                details: { tableName: updated.name, name: colName, definition: colDef },
            });
        } else if (JSON.stringify(current.columns[colName]) !== JSON.stringify(colDef)) {
            changes.push({
                type: 'modify_column',
                description: `Modify column ${colName}`,
                details: { tableName: updated.name, name: colName, oldDef: current.columns[colName], newDef: colDef },
            });
        }
    }

    for (const colName of Object.keys(current.columns)) {
        if (!updated.columns[colName]) {
            changes.push({
                type: 'drop_column',
                description: `Drop column ${colName}`,
                details: { tableName: updated.name, name: colName },
            });
        }
    }

    // Check indexes
    const currentIndexMap = new Map(current.indexes.map((idx: any) => [idx.name, idx]));
    const updatedIndexMap = new Map(updated.indexes.map((idx: any) => [idx.name, idx]));

    for (const [idxName, idxDef] of updatedIndexMap) {
        if (!currentIndexMap.has(idxName)) {
            changes.push({
                type: 'add_index',
                description: `Add index ${idxName}`,
                details: { tableName: updated.name, name: idxName, definition: idxDef },
            });
        }
    }

    for (const idxName of currentIndexMap.keys()) {
        if (!updatedIndexMap.has(idxName)) {
            changes.push({
                type: 'drop_index',
                description: `Drop index ${idxName}`,
                details: { tableName: updated.name, name: idxName },
            });
        }
    }

    return changes;
}

async function main() {
    try {
        // Clean up any existing test database
        await cleanupDb();

        consola.info('\n1. Testing initial schema migration (v1)...');
        await runMigration('src/test/schemas/v1.ts');

        consola.info('\n2. Testing schema changes (v2) with dry run...');
        await runMigration('src/test/schemas/v2.ts', true);

        consola.info('\n3. Applying schema changes (v2)...');
        await runMigration('src/test/schemas/v2.ts');

        // Clean up
        await cleanupDb();
        consola.success('\nTest completed successfully!');
    } catch (error) {
        consola.error('Test failed:', error);
        process.exit(1);
    }
}

main().catch((error) => {
    consola.error('Unhandled error:', error);
    process.exit(1);
});