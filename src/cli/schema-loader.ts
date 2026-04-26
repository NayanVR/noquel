import { consola } from 'consola';
import { pathToFileURL } from 'url';
import type { ColumnDef, TableDef } from '../types/schema';

function createMutableCopy(tableDef: TableDef): TableDef {
    const mutableColumns: Record<string, ColumnDef> = {};

    // Create mutable copies of each column definition
    for (const [key, column] of Object.entries(tableDef.columns)) {
        mutableColumns[key] = {
            type: column.type,
            name: column.name,
            options: { ...column.options },
            constraints: { ...column.constraints },
        };
    }

    // Create mutable copy of indexes
    const mutableIndexes = tableDef.indexes.map(index => ({
        name: index.name,
        columns: [...index.columns],
        unique: index.unique,
    }));

    // Return a new mutable table definition
    return {
        name: tableDef.name,
        columns: mutableColumns,
        indexes: mutableIndexes,
    };
}

export async function loadSchemas(schemaPath: string): Promise<Record<string, TableDef>> {
    try {
        const schemaModule = await import(pathToFileURL(schemaPath).href);
        const tables: Record<string, TableDef> = {};

        for (const [exportName, exportValue] of Object.entries(schemaModule)) {
            consola.debug(`Processing export: ${exportName}`);
            consola.debug('Value:', exportValue);

            if (isTableDef(exportValue)) {
                consola.debug(`Found table definition: ${exportValue.name}`);
                tables[exportValue.name] = exportValue;
            }
        }

        return tables;
    } catch (error) {
        consola.error('Schema loading error:', error);
        throw new Error(`Failed to load schema from ${schemaPath}: ${error}`);
    }
}

function isTableDef(value: any): value is TableDef {
    return value &&
        typeof value === 'object' &&
        'name' in value &&
        'columns' in value &&
        'indexes' in value;
}