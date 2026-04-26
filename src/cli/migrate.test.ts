import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { Database } from '../core/database';
import { noquelTable, t } from '../schema/builder';

const TEST_DB = 'test.noquel';

describe('Migration Tests', () => {
    let db: Database;

    beforeEach(async () => {
        if (existsSync(TEST_DB)) {
            await unlink(TEST_DB);
        }
        db = new Database(TEST_DB);
        await db.init();
    });

    afterEach(async () => {
        await db.close();
        if (existsSync(TEST_DB)) {
            await unlink(TEST_DB);
        }
    });

    test('should create a new table', async () => {
        const users = noquelTable(
            'users',
            {
                id: t.integer('id').primaryKey({ autoIncrement: true }),
                name: t.varchar('name', { length: 256 }).notNull(),
                email: t.varchar('email', { length: 256 }).notNull(),
            },
            (table) => [
                t.uniqueIndex('email_idx').on(table.email),
            ],
        );

        await db.createTable(users);
        const tables = await db.getTables();
        expect(tables).toHaveLength(1);
        expect(tables[0].name).toBe('users');
        expect(Object.keys(tables[0].columns)).toHaveLength(3);
        expect(tables[0].indexes).toHaveLength(1);
    });

    test('should add a column to existing table', async () => {
        // Create initial table
        const users = noquelTable(
            'users',
            {
                id: t.integer('id').primaryKey({ autoIncrement: true }),
                name: t.varchar('name', { length: 256 }).notNull(),
            }
        );

        await db.createTable(users);

        // Add new column
        await db.addColumn('users', 'email', t.varchar('email', { length: 256 }).notNull().build());

        const tables = await db.getTables();
        expect(Object.keys(tables[0].columns)).toHaveLength(3);
        expect(tables[0].columns['email']).toBeDefined();
    });

    test('should drop a column from existing table', async () => {
        // Create initial table
        const users = noquelTable(
            'users',
            {
                id: t.integer('id').primaryKey({ autoIncrement: true }),
                name: t.varchar('name', { length: 256 }).notNull(),
                email: t.varchar('email', { length: 256 }).notNull(),
            }
        );

        await db.createTable(users);

        // Drop column
        await db.dropColumn('users', 'email');

        const tables = await db.getTables();
        expect(Object.keys(tables[0].columns)).toHaveLength(2);
        expect(tables[0].columns['email']).toBeUndefined();
    });

    test('should create and drop indexes', async () => {
        // Create initial table
        const users = noquelTable(
            'users',
            {
                id: t.integer('id').primaryKey({ autoIncrement: true }),
                name: t.varchar('name', { length: 256 }).notNull(),
                email: t.varchar('email', { length: 256 }).notNull(),
            }
        );

        await db.createTable(users);

        // Add index
        await db.createIndex('users', {
            name: 'email_idx',
            columns: ['email'],
            unique: true,
        });

        let tables = await db.getTables();
        expect(tables[0].indexes).toHaveLength(1);
        expect(tables[0].indexes[0].name).toBe('email_idx');

        // Drop index
        await db.dropIndex('users', 'email_idx');

        tables = await db.getTables();
        expect(tables[0].indexes).toHaveLength(0);
    });

    test('should drop a table', async () => {
        // Create initial table
        const users = noquelTable(
            'users',
            {
                id: t.integer('id').primaryKey({ autoIncrement: true }),
                name: t.varchar('name', { length: 256 }).notNull(),
            }
        );

        await db.createTable(users);
        let tables = await db.getTables();
        expect(tables).toHaveLength(1);

        // Drop table
        await db.dropTable('users');

        tables = await db.getTables();
        expect(tables).toHaveLength(0);
    });

    test('should modify a column', async () => {
        // Create initial table
        const users = noquelTable(
            'users',
            {
                id: t.integer('id').primaryKey({ autoIncrement: true }),
                name: t.varchar('name', { length: 128 }).notNull(),
            }
        );

        await db.createTable(users);

        // Modify column to increase length
        await db.modifyColumn('users', 'name', t.varchar('name', { length: 256 }).notNull().build());

        const tables = await db.getTables();
        expect(tables[0].columns['name'].options.length).toBe(256);
    });
});