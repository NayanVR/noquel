import type { ColumnDef, ColumnType, EnumDef, TableDef } from '../types/schema';

export interface ColumnBuilder<T> {
    primaryKey(options?: { autoIncrement?: boolean }): ColumnBuilder<T>;
    notNull(): ColumnBuilder<T>;
    default(value: T): ColumnBuilder<T>;
    build(): ColumnDef;
}

export interface IndexBuilder {
    on(column: { name: string }): { name: string; columns: string[]; unique: boolean };
}

class BaseColumnBuilder<T> implements ColumnBuilder<T> {
    protected options: Record<string, any> = {};
    protected constraints: Record<string, any> = {};

    constructor(protected name: string, protected type: ColumnType) { }

    primaryKey(options: { autoIncrement?: boolean } = {}): ColumnBuilder<T> {
        this.constraints.primaryKey = true;
        this.constraints.autoIncrement = options.autoIncrement;
        return this;
    }

    notNull(): ColumnBuilder<T> {
        this.constraints.notNull = true;
        return this;
    }

    default(value: T): ColumnBuilder<T> {
        this.constraints.default = value;
        return this;
    }

    build(): ColumnDef {
        return {
            type: this.type,
            name: this.name,
            options: this.options,
            constraints: this.constraints,
        };
    }
}

class IntegerColumnBuilder extends BaseColumnBuilder<number> {
    constructor(name?: string) {
        super(name || '', 'integer');
    }
}

class VarcharColumnBuilder extends BaseColumnBuilder<string> {
    constructor(name?: string, options: { length?: number } = {}) {
        super(name || '', 'varchar');
        this.options.length = options.length || 255;
    }
}

class EnumColumnBuilder<T extends readonly string[]> extends BaseColumnBuilder<T[number]> {
    constructor(name: string, values: T) {
        super(name, 'enum');
        this.options.values = values;
    }
}

class IndexBuilderImpl implements IndexBuilder {
    constructor(private indexName: string, private isUnique: boolean = false) { }

    on(column: { name: string }): { name: string; columns: string[]; unique: boolean } {
        return {
            name: this.indexName,
            columns: [column.name],
            unique: this.isUnique,
        };
    }
}

export const t = {
    integer(name?: string): ColumnBuilder<number> {
        return new IntegerColumnBuilder(name);
    },

    varchar(name?: string, options?: { length?: number }): ColumnBuilder<string> {
        return new VarcharColumnBuilder(name, options);
    },

    uniqueIndex(name: string): IndexBuilder {
        return new IndexBuilderImpl(name, true);
    },

    index(name: string): IndexBuilder {
        return new IndexBuilderImpl(name, false);
    },
};

export function noquelTable(
    name: string,
    columns: Record<string, ColumnBuilder<any>>,
    indexBuilder?: (table: Record<string, { name: string }>) => Array<{ name: string; columns: string[]; unique: boolean }>,
): TableDef {
    const builtColumns: Record<string, ColumnDef> = {};
    const columnRefs: Record<string, { name: string }> = {};

    for (const [key, builder] of Object.entries(columns)) {
        (builder as any).name = key;
        builtColumns[key] = builder.build();
        columnRefs[key] = { name: key };
    }

    return {
        name,
        columns: builtColumns,
        indexes: indexBuilder ? indexBuilder(columnRefs) : [],
    };
}

export function noquelEnum<T extends readonly string[]>(name: string, values: T): EnumDef<T> & (() => ColumnBuilder<T[number]>) {
    const builder = () => new EnumColumnBuilder(name, values);

    Object.defineProperties(builder, {
        name: { value: name, writable: false, enumerable: true },
        values: { value: values, writable: false, enumerable: true }
    });

    return builder as unknown as EnumDef<T> & (() => ColumnBuilder<T[number]>);
}