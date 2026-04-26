import { consola } from 'consola';
import { Database } from '../core/database';
import type { MigrationOperation, MigrationPlan, MigrationResult } from '../types/migration';
import type { TableDef } from '../types/schema';
import { VersionManager } from './version-manager';

export class Migrator {
    private versionManager: VersionManager;

    constructor(
        private db: Database,
        private migrationsPath: string
    ) {
        this.versionManager = new VersionManager(migrationsPath);
    }

    private async generateMigrationPlan(
        currentTables: Record<string, TableDef>,
        targetTables: Record<string, TableDef>
    ): Promise<MigrationPlan> {
        const operations: MigrationOperation[] = [];
        const rollbackOperations: MigrationOperation[] = [];

        // Handle dropped tables
        for (const tableName of Object.keys(currentTables)) {
            if (!targetTables[tableName]) {
                operations.push({
                    type: 'dropTable',
                    table: tableName,
                    details: { schema: currentTables[tableName] }
                });
                rollbackOperations.push({
                    type: 'createTable',
                    table: tableName,
                    details: { schema: currentTables[tableName] }
                });
            }
        }

        // Handle new and modified tables
        for (const [tableName, targetTable] of Object.entries(targetTables)) {
            const currentTable = currentTables[tableName];

            if (!currentTable) {
                // New table
                operations.push({
                    type: 'createTable',
                    table: tableName,
                    details: { schema: targetTable }
                });
                rollbackOperations.push({
                    type: 'dropTable',
                    table: tableName,
                    details: {}
                });
                continue;
            }

            // First, handle index changes to avoid dependency issues
            // Drop indexes that reference columns that will be dropped
            const currentIndexes = new Map(currentTable.indexes.map(idx => [idx.name, idx]));
            const targetIndexes = new Map(targetTable.indexes.map(idx => [idx.name, idx]));

            // Find columns that will be dropped
            const columnsToBeDropped = new Set(
                Object.keys(currentTable.columns).filter(col => !targetTable.columns[col])
            );

            // Drop indexes that reference columns that will be dropped
            for (const index of currentTable.indexes) {
                if (
                    index.columns.some(col => columnsToBeDropped.has(col)) || // Index references dropped column
                    !targetIndexes.has(index.name) // Index doesn't exist in target schema
                ) {
                    operations.push({
                        type: 'dropIndex',
                        table: tableName,
                        details: { name: index.name }
                    });
                    rollbackOperations.push({
                        type: 'createIndex',
                        table: tableName,
                        details: { index }
                    });
                }
            }

            // Handle column changes
            for (const [columnName, targetColumn] of Object.entries(targetTable.columns)) {
                const currentColumn = currentTable.columns[columnName];

                if (!currentColumn) {
                    // New column
                    operations.push({
                        type: 'addColumn',
                        table: tableName,
                        details: { name: columnName, column: targetColumn }
                    });
                    rollbackOperations.push({
                        type: 'dropColumn',
                        table: tableName,
                        details: { name: columnName }
                    });
                } else if (JSON.stringify(currentColumn) !== JSON.stringify(targetColumn)) {
                    // Modified column
                    operations.push({
                        type: 'modifyColumn',
                        table: tableName,
                        details: { name: columnName, oldColumn: currentColumn, newColumn: targetColumn }
                    });
                    rollbackOperations.push({
                        type: 'modifyColumn',
                        table: tableName,
                        details: { name: columnName, oldColumn: targetColumn, newColumn: currentColumn }
                    });
                }
            }

            // Handle dropped columns (after their indexes are dropped)
            for (const columnName of Object.keys(currentTable.columns)) {
                if (!targetTable.columns[columnName]) {
                    operations.push({
                        type: 'dropColumn',
                        table: tableName,
                        details: { name: columnName, column: currentTable.columns[columnName] }
                    });
                    rollbackOperations.push({
                        type: 'addColumn',
                        table: tableName,
                        details: { name: columnName, column: currentTable.columns[columnName] }
                    });
                }
            }

            // Add new indexes (after all column operations)
            for (const index of targetTable.indexes) {
                if (!currentIndexes.has(index.name)) {
                    operations.push({
                        type: 'createIndex',
                        table: tableName,
                        details: { index }
                    });
                    rollbackOperations.push({
                        type: 'dropIndex',
                        table: tableName,
                        details: { name: index.name }
                    });
                }
            }
        }

        return {
            targetVersion: await this.versionManager.saveVersion(targetTables, 'Schema migration'),
            operations,
            rollbackOperations
        };
    }

    private async applyOperation(operation: MigrationOperation): Promise<void> {
        switch (operation.type) {
            case 'createTable':
                await this.db.createTable(operation.details.schema);
                break;
            case 'dropTable':
                await this.db.dropTable(operation.table);
                break;
            case 'addColumn':
                await this.db.addColumn(
                    operation.table,
                    operation.details.name,
                    operation.details.column
                );
                break;
            case 'dropColumn':
                await this.db.dropColumn(operation.table, operation.details.name);
                break;
            case 'modifyColumn':
                await this.db.modifyColumn(
                    operation.table,
                    operation.details.name,
                    operation.details.newColumn
                );
                break;
            case 'createIndex':
                await this.db.createIndex(operation.table, operation.details.index);
                break;
            case 'dropIndex':
                await this.db.dropIndex(operation.table, operation.details.name);
                break;
            default:
                throw new Error(`Unknown operation type: ${(operation as any).type}`);
        }
    }

    async migrate(targetTables: Record<string, TableDef>): Promise<MigrationResult> {
        // Verify schema integrity
        const currentTables = await this.db.getTables();
        const currentTablesRecord = Object.fromEntries(
            Object.entries(currentTables)
        ) as Record<string, TableDef>;

        const isIntact = await this.versionManager.verifySchemaIntegrity(currentTablesRecord);
        if (!isIntact) {
            return {
                success: false,
                appliedOperations: [],
                error: new Error('Schema integrity check failed. Database schema has been modified outside of migrations.'),
                rollbackNeeded: false
            };
        }

        const plan = await this.generateMigrationPlan(currentTablesRecord, targetTables);
        const appliedOperations: MigrationOperation[] = [];

        try {
            for (const operation of plan.operations) {
                await this.applyOperation(operation);
                appliedOperations.push(operation);
            }

            return {
                success: true,
                appliedOperations,
                rollbackNeeded: false
            };
        } catch (error) {
            // Attempt rollback
            for (let i = appliedOperations.length - 1; i >= 0; i--) {
                const rollbackOp = plan.rollbackOperations[i];
                try {
                    await this.applyOperation(rollbackOp);
                } catch (rollbackError) {
                    consola.error('Rollback failed:', rollbackError);
                    break;
                }
            }

            return {
                success: false,
                appliedOperations,
                error: error as Error,
                rollbackNeeded: true
            };
        }
    }

    async rollbackToVersion(targetVersion: string): Promise<MigrationResult> {
        consola.info(`Rolling back to version: ${targetVersion}`);

        const targetSchema = await this.versionManager.loadVersion(targetVersion);
        if (!targetSchema) {
            consola.error(`Target version ${targetVersion} not found`);
            return {
                success: false,
                appliedOperations: [],
                error: new Error(`Target version ${targetVersion} not found`),
                rollbackNeeded: false
            };
        }

        consola.debug('Target schema loaded:', targetSchema.metadata);

        // Get current tables from database
        const currentTables = await this.db.getTables();
        const currentTablesRecord = Object.fromEntries(
            Object.entries(currentTables)
        ) as Record<string, TableDef>;

        consola.debug('Current tables:', Object.keys(currentTablesRecord));
        consola.debug('Target tables:', Object.keys(targetSchema.tables));

        // Generate migration plan from current state to target version state
        const plan = await this.generateMigrationPlan(currentTablesRecord, targetSchema.tables);
        consola.debug('Generated migration plan:', {
            operationCount: plan.operations.length,
            operations: plan.operations.map(op => `${op.type} on ${op.table}`)
        });

        const appliedOperations: MigrationOperation[] = [];

        try {
            for (const operation of plan.operations) {
                consola.info(`Executing operation: ${operation.type} on ${operation.table}`);
                await this.applyOperation(operation);
                appliedOperations.push(operation);
            }

            // Restore the target version instead of creating a new one
            consola.info('Restoring version:', targetVersion);
            await this.versionManager.restoreVersion(targetVersion);

            consola.success('Rollback completed successfully');
            return {
                success: true,
                appliedOperations,
                rollbackNeeded: false
            };
        } catch (error) {
            consola.error('Error during rollback:', error);
            // Attempt to roll forward to the previous state
            consola.info('Attempting to roll forward to previous state');
            for (let i = appliedOperations.length - 1; i >= 0; i--) {
                const rollbackOp = plan.rollbackOperations[i];
                try {
                    consola.info(`Rolling forward operation: ${rollbackOp.type} on ${rollbackOp.table}`);
                    await this.applyOperation(rollbackOp);
                } catch (rollbackError) {
                    consola.error('Roll forward failed:', rollbackError);
                    break;
                }
            }

            return {
                success: false,
                appliedOperations,
                error: error as Error,
                rollbackNeeded: true
            };
        }
    }

    async verifySchemaIntegrity(tables: Record<string, TableDef>): Promise<boolean> {
        return this.versionManager.verifySchemaIntegrity(tables);
    }

    getVersionHistory() {
        return this.versionManager.getVersionHistory();
    }

    getCurrentVersion() {
        return this.versionManager.getCurrentVersion();
    }
}