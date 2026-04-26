# Noquel

A SQLite-inspired database without SQL, using direct type-safe function calls. Built with Bun.

## Features

- Single-file database storage
- Type-safe schema definitions
- Modern, fluent API for CRUD operations
- Built-in migration tool
- LRU cache for performance
- Support for indexes and constraints

## Installation

```bash
bun add noquel
```

## Usage

### Schema Definition

```typescript
// schemas.ts
import { noquelTable, t } from 'noquel';

export const users = noquelTable(
  'users',
  {
    id: t.integer().primaryKey({ autoIncrement: true }),
    firstName: t.varchar('first_name', { length: 256 }),
    lastName: t.varchar('last_name', { length: 256 }),
    email: t.varchar().notNull(),
    role: t.varchar().default('user'),
  },
  (table) => [t.uniqueIndex('email_idx').on(table.email)],
);
```

### Database Operations

```typescript
import { Database } from 'noquel';

const db = new Database('myapp.noquel');
await db.init();

// Insert
const user = {
  firstName: 'John',
  lastName: 'Doe',
  email: 'john@example.com',
};
await db.insert(users).values(user).execute();

// Query
const result = await db.select()
  .from(users)
  .where(eq(users.email, 'john@example.com'))
  .execute();

// Update
await db.update(users)
  .set({ firstName: 'Jane' })
  .where(eq(users.email, 'john@example.com'))
  .execute();

// Delete
await db.delete(users)
  .where(eq(users.email, 'john@example.com'))
  .execute();
```

## Migration Tool

The `noquel-migrate` CLI tool helps you manage database schema changes. It compares your schema definition file with the current database state and applies necessary changes.

### Running Migrations

```bash
# Using npx
npx noquel-migrate schemas.ts [database-file]

# Using bun
bunx noquel-migrate schemas.ts [database-file]
```

The tool will:
1. Load your schema definitions from the specified file
2. Compare with the current database schema
3. Apply necessary changes:
   - Create new tables
   - Add/modify/drop columns
   - Create/drop indexes

### Migration Operations

The tool supports the following operations:

- **Create Table**: When a new table is defined in the schema
- **Drop Table**: When a table is removed from the schema
- **Add Column**: When a new column is added to a table
- **Drop Column**: When a column is removed from a table
- **Modify Column**: When a column's definition changes (type, constraints, etc.)
- **Create Index**: When a new index is defined
- **Drop Index**: When an index is removed

### Example

```typescript
// Old schema
export const users = noquelTable(
  'users',
  {
    id: t.integer().primaryKey({ autoIncrement: true }),
    name: t.varchar('name', { length: 256 }),
  }
);

// New schema
export const users = noquelTable(
  'users',
  {
    id: t.integer().primaryKey({ autoIncrement: true }),
    firstName: t.varchar('first_name', { length: 256 }),
    lastName: t.varchar('last_name', { length: 256 }),
    email: t.varchar().notNull(),
  },
  (table) => [t.uniqueIndex('email_idx').on(table.email)],
);

// Running migration
$ bunx noquel-migrate schemas.ts myapp.noquel

// Output:
// Updating table: users
//   - Drop column name
//   - Add column firstName
//   - Add column lastName
//   - Add column email
//   - Add index email_idx
// Migration completed successfully!
```

## Development

```bash
# Install dependencies
bun install

# Run tests
bun test

# Build
bun run build
```

## License

MIT
