import type { Database } from '../core/database';
import type { TableDef } from '../types/schema';

export class QueryBuilder<T extends Record<string, any>> {
    constructor(private db: Database) { }

    select() {
        return new SelectBuilder<T>(this.db);
    }

    insert<Table extends TableDef>(table: Table) {
        return new InsertBuilder<Table>(this.db, table);
    }

    update<Table extends TableDef>(table: Table) {
        return new UpdateBuilder<Table>(this.db, table);
    }

    delete<Table extends TableDef>(table: Table) {
        return new DeleteBuilder<Table>(this.db, table);
    }
}

export class SelectBuilder<T> {
    private conditions: Record<string, any> = {};
    private tableName: string = '';

    constructor(private db: Database) { }

    from<Table extends TableDef>(table: Table): SelectBuilder<T> {
        this.tableName = table.name;
        return this;
    }

    where(condition: Record<string, any>): SelectBuilder<T> {
        this.conditions = { ...this.conditions, ...condition };
        return this;
    }

    async execute(): Promise<T[]> {
        return this.db.find(this.tableName, this.conditions) as Promise<T[]>;
    }
}

export class InsertBuilder<Table extends TableDef> {
    constructor(
        private db: Database,
        private table: Table
    ) { }

    values(data: Record<string, any>) {
        return new InsertValuesBuilder(this.db, this.table, data);
    }
}

export class InsertValuesBuilder<Table extends TableDef> {
    constructor(
        private db: Database,
        private table: Table,
        private data: Record<string, any>
    ) { }

    async execute(): Promise<void> {
        await this.db.insert(this.table.name, this.data);
    }
}

export class UpdateBuilder<Table extends TableDef> {
    private conditions: Record<string, any> = {};
    private updates: Record<string, any> = {};

    constructor(
        private db: Database,
        private table: Table
    ) { }

    set(updates: Record<string, any>): UpdateBuilder<Table> {
        this.updates = updates;
        return this;
    }

    where(condition: Record<string, any>): UpdateBuilder<Table> {
        this.conditions = condition;
        return this;
    }

    async execute(): Promise<void> {
        // TODO: Implement update operation in Database class
        throw new Error('Not implemented');
    }
}

export class DeleteBuilder<Table extends TableDef> {
    private conditions: Record<string, any> = {};

    constructor(
        private db: Database,
        private table: Table
    ) { }

    where(condition: Record<string, any>): DeleteBuilder<Table> {
        this.conditions = condition;
        return this;
    }

    async execute(): Promise<void> {
        // TODO: Implement delete operation in Database class
        throw new Error('Not implemented');
    }
}

export function eq<T extends Record<string, any>, K extends keyof T>(
    column: T[K],
    value: T[K]
): Record<string, any> {
    return { [column as string]: value };
}