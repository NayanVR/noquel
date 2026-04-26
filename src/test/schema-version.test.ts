import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { Database } from "../core/database";
import { noquelTable, t } from "../schema/builder";

describe("Schema Version Tests", () => {
    const dbPath = "test.noquel";
    let db: Database;

    beforeEach(async () => {
        // Clean up any existing test files
        try {
            await rm(dbPath);
            await rm(`${dbPath}.schema`);
        } catch { }

        db = new Database(dbPath);
        await db.init();
    });

    afterEach(async () => {
        // Clean up test files
        try {
            await rm(dbPath);
            await rm(`${dbPath}.schema`);
        } catch { }
    });

    test("should track schema versions correctly", async () => {
        // Initial schema
        const usersV1 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                name: t.varchar("name", { length: 128 }).notNull(),
                email: t.varchar("email", { length: 256 }).notNull(),
            },
            (table) => [t.uniqueIndex("email_idx").on(table.email)]
        );

        // Apply initial schema
        const version1 = await db.applySchema([usersV1]);
        expect(version1.version).toBe(1);
        expect(db.getCurrentVersion()?.version).toBe(1);

        // Updated schema
        const usersV2 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                firstName: t.varchar("first_name", { length: 128 }).notNull(),
                lastName: t.varchar("last_name", { length: 128 }).notNull(),
                email: t.varchar("email", { length: 256 }).notNull(),
            },
            (table) => [
                t.uniqueIndex("email_idx").on(table.email),
                t.index("name_idx").on(table.firstName),
            ]
        );

        // Apply updated schema
        const version2 = await db.applySchema([usersV2]);
        expect(version2.version).toBe(2);
        expect(db.getCurrentVersion()?.version).toBe(2);

        // Verify version history
        const versions = db.getSchemaVersions();
        expect(versions).toHaveLength(2);
    });

    test("should detect schema mismatches", async () => {
        // Initial schema
        const usersV1 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                name: t.varchar("name", { length: 128 }).notNull(),
            }
        );

        await db.applySchema([usersV1]);

        // Modified schema
        const usersV2 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                name: t.varchar("name", { length: 256 }).notNull(), // Changed length
            }
        );

        // Validate schema
        const validation = await db.validateSchema([usersV2]);
        expect(validation.isValid).toBe(false);
        expect(validation.errors).toContain("Column definition mismatch: users.name");
    });

    test("should rollback to previous version", async () => {
        // Initial schema
        const usersV1 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                name: t.varchar("name", { length: 128 }).notNull(),
            }
        );

        await db.applySchema([usersV1]);

        // Updated schema
        const usersV2 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                firstName: t.varchar("first_name", { length: 128 }).notNull(),
                lastName: t.varchar("last_name", { length: 128 }).notNull(),
            }
        );

        await db.applySchema([usersV2]);

        // Rollback to version 1
        const rolledBack = await db.rollback(1);
        expect(rolledBack?.version).toBe(1);
        expect(db.getCurrentVersion()?.version).toBe(1);

        // Verify schema validation after rollback
        const validation = await db.validateSchema([usersV1]);
        expect(validation.isValid).toBe(true);
    });

    test("should persist schema history across database restarts", async () => {
        // Initial schema
        const usersV1 = noquelTable(
            "users",
            {
                id: t.integer("id").primaryKey({ autoIncrement: true }),
                name: t.varchar("name", { length: 128 }).notNull(),
            }
        );

        await db.applySchema([usersV1]);

        // Create a new database instance (simulating restart)
        const db2 = new Database(dbPath);
        await db2.init();

        // Verify schema history was loaded
        expect(db2.getCurrentVersion()?.version).toBe(1);
        const validation = await db2.validateSchema([usersV1]);
        expect(validation.isValid).toBe(true);
    });
});