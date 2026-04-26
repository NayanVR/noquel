# Plan and Rules for Noquel in Bun

## Objective

Build **Noquel**, a SQLite-inspired database without SQL, using direct, type-safe function calls for CRUD operations, implemented in Bun. Store the database in a single file (e.g., `mydb.noquel`). Define schemas in `schemas.ts` with a Drizzle-like API, supporting enums, constraints, and indexes. Include mandatory LRU cache and migration tool. Distribute as an npm package (`npm install noquel`).

## Plan

### 1. Schema Definition API

- **Objective**: Replicate Drizzle’s fluent, type-safe schema API with enums, constraints, and indexes in `schemas.ts`.
- **Implementation**:

  - **Enum**: Use `noquelEnum` for enums.
  - **Table**: Use `noquelTable` for columns (`integer`, `varchar`, `enum`), constraints (`primaryKey`, `notNull`, `references`, `default`), and indexes (`uniqueIndex`).
  - **Example**:

    ```typescript
    // schemas.ts
    export const rolesEnum = noquelEnum("roles", [
      "guest",
      "user",
      "admin",
    ] as const);

    export const users = noquelTable(
      "users",
      {
        id: t.integer().primaryKey({ autoIncrement: true }),
        firstName: t.varchar("first_name", { length: 256 }),
        lastName: t.varchar("last_name", { length: 256 }),
        email: t.varchar().notNull(),
        invitee: t.integer().references(() => users.id),
        role: rolesEnum().default("guest"),
      },
      (table) => [t.uniqueIndex("email_idx").on(table.email)],
    );
    ```

### 2. Single-File Database

- **Objective**: Store all data (schema, records, indexes) in a single `.noquel` file.
- **Implementation**:
  - **File Structure**: Header for metadata, 4KB pages for schema, records, and B-tree nodes.
  - **Initialization**: Use `new DB(filename)` to open/create the `.noquel` file.

### 3. Core Implementation in Bun

- **Pager**: Use Bun’s `fs` for 4KB page I/O, cache with `lru-cache` (max 1000 pages).
- **B-Tree**: Implement for primary keys, unique indexes, and foreign keys using `ArrayBuffer`.
- **Schema Storage**: Store metadata in a dedicated page.
- **Transactions**: Use WAL with `Bun.write` for atomicity.

### 4. Type-Safe CRUD API

- **Objective**: Implement Drizzle-like APIs (`insert`, `select`, `update`, `delete`).
- **Implementation**:

  - Support `db.insert(table).values()`, `db.select().from()`, `db.update(table).set().where()`, `db.delete(table).where()` with `eq`.
  - Example:

    ```typescript
    const db = new DB("mydb.noquel");
    const user: typeof users.$inferInsert = {
      firstName: "John",
      lastName: "Doe",
      email: "john@example.com",
      role: "user",
    };
    await db.insert(users).values(user).execute();
    console.log("New user created!");

    const usersList = await db.select().from(users);
    console.log("Getting all users from the database: ", usersList);

    await db
      .update(users)
      .set({ firstName: "Jane" })
      .where(eq(users.email, user.email))
      .execute();
    console.log("User info updated!");

    await db.delete(users).where(eq(users.email, user.email)).execute();
    console.log("User deleted!");
    ```

  - **API**:
    ```typescript
    function eq<T extends Record<string, any>, K extends keyof T>(
      column: T[K],
      value: T[K],
    );
    class DB {
      constructor(filename: string);
      insert<T extends Record<string, ColumnDef>>(
        table: ReturnType<typeof noquelTable>,
      );
      select();
      update<T extends Record<string, ColumnDef>>(
        table: ReturnType<typeof noquelTable>,
      );
      delete<T extends Record<string, ColumnDef>>(
        table: ReturnType<typeof noquelTable>,
      );
      execute();
    }
    ```

### 5. Migration Tool

- **Purpose**: Manage schema changes from `schemas.ts`.
- **Implementation**: Build `noquel-migrate` CLI to compare `schemas.ts` with stored metadata, update schemas/indexes.
- **CLI**: `bunx noquel-migrate --schema schemas.ts`.

### 6. Performance Optimizations

- **Pager**: Use `lru-cache` (mandatory).
- **B-Tree**: Optimize node size (100-200 keys), use `ArrayBuffer`.
- **Serialization**: Use `Buffer` for records.
- **Concurrency**: Use `Worker` for parallel tasks.
- **Batching**: Queue operations for `execute()`.

### 7. Data Integrity

- **Validation**: Enforce `notNull`, `references`, `enum`, `default`, `unique`, `primaryKey` in TypeScript.
- **WAL**: Use `Bun.file` and `Bun.write` for atomicity.

### 8. Development Steps

1. **Core**: Build pager, B-tree, schema storage, WAL in `.noquel` file.
2. **API**: Implement type-safe schema and CRUD APIs.
3. **Migration Tool**: Develop `noquel-migrate` CLI.
4. **Testing & Optimization**: Test with `bun test`, benchmark with 1M records, optimize.

## Rules

1. **Schema Definition**:
   - Define in `schemas.ts` using Drizzle-like API (`noquelTable`, `noquelEnum`).
   - Support `integer`, `varchar`, `enum`, constraints (`primaryKey`, `notNull`, `references`, `default`), and `uniqueIndex`.
2. **Single-File Database**:
   - Store all data in one `.noquel` file, initialized with `new DB(filename)`.
3. **Type-Safety**:
   - Use TypeScript type inference via `$inferInsert` and `$inferSelect`.
   - Validate constraints at compile time.
4. **CRUD API**:
   - Implement `db.insert(table).values()`, `db.select().from()`, `db.update(table).set().where()`, `db.delete(table).where()` with `eq`.
   - Support batching with `execute()`.
5. **Mandatory LRU Cache**:
   - Use `lru-cache` (max 1000 pages).
6. **Migration Tool**:
   - Implement `noquel-migrate` CLI for `schemas.ts`.
7. **Performance**:
   - Use `Buffer` for serialization, `ArrayBuffer` for B-tree keys.
   - Batch operations, use `Worker`.
8. **Data Integrity**:
   - Enforce constraints in TypeScript.
   - Use WAL.
9. **No SQL**:
   - Direct function calls, no SQL parser.
10. **Bun-Specific**:
    - Use Bun’s `file`, `Worker`, etc.
    - Require Bun (`engines: { bun: ">=1.0.0" }`).
11. **Distribution**:
    - Single npm package with core, API, migration tool.

## Summary

- **Schema**: Drizzle-like in `schemas.ts` with enums, constraints, indexes.
- **Database**: Single `.noquel` file, initialized with `new DB(filename)`.
- **API**: Type-safe CRUD with Drizzle-like syntax.
- **Migration**: `noquel-migrate` CLI.
- **Performance**: `lru-cache`, `Buffer`, `Bun.Worker`.
- **Integrity**: Constraints, WAL.
