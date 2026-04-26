import { noquelEnum, noquelTable, t } from '../../schema/builder';

// Define role enum with new role
export const userRole = noquelEnum('user_role', ['guest', 'user', 'admin', 'superadmin'] as const);

// Define users table with changes
export const users = noquelTable(
    'users',
    {
        id: t.integer('id').primaryKey({ autoIncrement: true }),
        firstName: t.varchar('first_name', { length: 128 }).notNull(), // Split name into first/last
        lastName: t.varchar('last_name', { length: 128 }).notNull(),
        email: t.varchar('email', { length: 256 }).notNull(),
        role: userRole().default('guest'),
        createdAt: t.integer('created_at').notNull(), // New column
    },
    (table) => [
        t.uniqueIndex('email_idx').on(table.email),
        t.index('name_idx').on(table.firstName), // New index
    ],
);

// New table
export const posts = noquelTable(
    'posts',
    {
        id: t.integer('id').primaryKey({ autoIncrement: true }),
        userId: t.integer('user_id').notNull(),
        title: t.varchar('title', { length: 256 }).notNull(),
        content: t.varchar('content', { length: 10000 }).notNull(),
        createdAt: t.integer('created_at').notNull(),
    },
    (table) => [
        t.index('user_posts_idx').on(table.userId),
    ],
);