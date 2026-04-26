export type ColumnType = 'integer' | 'varchar' | 'enum';

export interface ColumnDef {
    type: ColumnType;
    name: string;
    options: Record<string, any>;
    constraints: {
        primaryKey?: boolean;
        autoIncrement?: boolean;
        notNull?: boolean;
        default?: any;
    };
}

export interface Index {
    name: string;
    columns: string[];
    unique: boolean;
}

export interface TableDef {
    name: string;
    columns: Record<string, ColumnDef>;
    indexes: Index[];
}

export interface EnumDef<T extends readonly string[]> {
    name: string;
    values: T;
}