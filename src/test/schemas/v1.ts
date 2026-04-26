import { noquelEnum, noquelTable, t } from '../../schema/builder';

// Define role enum
export const userRole = noquelEnum('user_role', ['guest', 'user', 'admin'] as const);

// Define users table
export const users = noquelTable(
    'users',
    {
        id: t.integer('id').primaryKey({ autoIncrement: true }),
        name: t.varchar('name', { length: 128 }).notNull(),
        email: t.varchar('email', { length: 256 }).notNull(),
        role: userRole().default('guest'),
    },
    (table) => [
        t.uniqueIndex('email_idx').on(table.email),
    ],
);