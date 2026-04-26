import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync } from 'fs';
import { join } from 'path';
import { Migrator } from '../cli/migrator';
import { Database } from '../core/database';
import type { ColumnDef, ColumnType, TableDef } from '../types/schema';

describe('Schema Versioning Tests', () => {
    const testDir = join(process.cwd(), 'test-migrations');
    const dbPath = join(testDir, 'test.noquel');
    const migrationsPath = join(testDir, 'migrations');

    beforeEach(() => {
        // Clean up and create test directories
        try {
            rmSync(testDir, { recursive: true, force: true });
        } catch (error) {
            // Ignore if directory doesn't exist
        }
        mkdirSync(testDir, { recursive: true });
        mkdirSync(migrationsPath, { recursive: true });
    });

    test('should handle schema versioning and rollback', async () => {
        const db = new Database(dbPath);
        await db.init();
        const migrator = new Migrator(db, migrationsPath);

        // Initial schema (v1)
        const v1Tables: Record<string, TableDef> = {
            users: {
                name: 'users',
                columns: {
                    id: {
                        type: 'integer' as ColumnType,
                        name: 'id',
                        options: {},
                        constraints: {
                            primaryKey: true,
                            autoIncrement: true
                        }
                    },
                    name: {
                        type: 'varchar' as ColumnType,
                        name: 'name',
                        options: { length: 256 },
                        constraints: {
                            notNull: true
                        }
                    }
                },
                indexes: []
            }
        };

        // Apply v1
        const v1Result = await migrator.migrate(v1Tables);
        expect(v1Result.success).toBe(true);
        const v1Version = migrator.getCurrentVersion();
        expect(v1Version).toBeTruthy();

        // Modified schema (v2)
        const v2Tables: Record<string, TableDef> = {
            users: {
                name: 'users',
                columns: {
                    id: {
                        type: 'integer' as ColumnType,
                        name: 'id',
                        options: {},
                        constraints: {
                            primaryKey: true,
                            autoIncrement: true
                        }
                    },
                    firstName: {
                        type: 'varchar' as ColumnType,
                        name: 'firstName',
                        options: { length: 128 },
                        constraints: {
                            notNull: true
                        }
                    },
                    lastName: {
                        type: 'varchar' as ColumnType,
                        name: 'lastName',
                        options: { length: 128 },
                        constraints: {
                            notNull: true
                        }
                    }
                },
                indexes: [
                    {
                        name: 'name_idx',
                        columns: ['firstName', 'lastName'],
                        unique: false
                    }
                ]
            }
        };

        // Apply v2
        const v2Result = await migrator.migrate(v2Tables);
        expect(v2Result.success).toBe(true);
        const v2Version = migrator.getCurrentVersion();
        expect(v2Version).toBeTruthy();
        expect(v2Version).not.toBe(v1Version);

        // Verify version history
        const history = migrator.getVersionHistory();
        expect(history).toHaveLength(2);
        expect(history[0].version).toBe(v2Version);
        expect(history[1].version).toBe(v1Version);

        // Test rollback to v1
        const rollbackResult = await migrator.rollbackToVersion(v1Version);
        expect(rollbackResult.success).toBe(true);
        expect(migrator.getCurrentVersion()).toBe(v1Version);

        // Verify schema integrity after rollback
        const isIntact = await migrator.verifySchemaIntegrity(v1Tables);
        expect(isIntact).toBe(true);
    });

    test('should detect schema modifications outside migrations', async () => {
        const db = new Database(dbPath);
        await db.init();
        const migrator = new Migrator(db, migrationsPath);

        // Initial schema
        const initialTables: Record<string, TableDef> = {
            users: {
                name: 'users',
                columns: {
                    id: {
                        type: 'integer' as ColumnType,
                        name: 'id',
                        options: {},
                        constraints: {
                            primaryKey: true,
                            autoIncrement: true
                        }
                    }
                },
                indexes: []
            }
        };

        // Apply initial schema
        const initialResult = await migrator.migrate(initialTables);
        expect(initialResult.success).toBe(true);

        // Simulate a change outside migrations by directly modifying the database
        const newColumn: ColumnDef = {
            type: 'varchar' as ColumnType,
            name: 'name',
            options: { length: 256 },
            constraints: { notNull: true }
        };
        await db.addColumn('users', 'name', newColumn);

        // Try to apply a new migration
        const newTables: Record<string, TableDef> = {
            users: {
                name: 'users',
                columns: {
                    id: {
                        type: 'integer' as ColumnType,
                        name: 'id',
                        options: {},
                        constraints: {
                            primaryKey: true,
                            autoIncrement: true
                        }
                    },
                    email: {
                        type: 'varchar' as ColumnType,
                        name: 'email',
                        options: { length: 256 },
                        constraints: { notNull: true }
                    }
                },
                indexes: []
            }
        };

        // This should fail due to schema integrity check
        const result = await migrator.migrate(newTables);
        expect(result.success).toBe(false);
        expect(result.error?.message).toContain('Schema integrity check failed');
    });
});