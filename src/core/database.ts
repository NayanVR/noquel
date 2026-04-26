import type { ColumnDef, TableDef } from '../types/schema';
import { BTree } from './btree';
import { HeaderManager } from './header';
import { Pager } from './pager';

export class Database {
    private pager: Pager;
    private header: HeaderManager;
    private schemaBTree: BTree | null = null;
    private tables: Map<string, TableInfo>;

    constructor(private filename: string) {
        this.pager = new Pager(filename);
        this.header = new HeaderManager(this.pager);
        this.tables = new Map();
    }

    async init(): Promise<void> {
        await this.pager.init();
        await this.header.init();
        this.schemaBTree = new BTree(this.pager);
        await this.schemaBTree.init();
    }

    async createTable(tableDef: TableDef): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        // Create table metadata page
        const tableMetaPage = await this.pager.allocateNewPage();
        const tableInfo: TableInfo = {
            def: tableDef,
            dataRoot: await this.createBTreeForTable(),
            indexes: new Map(),
        };

        // Create indexes
        for (const index of tableDef.indexes) {
            const indexRoot = await this.createBTreeForTable();
            tableInfo.indexes.set(index.name, {
                root: indexRoot,
                columns: index.columns,
                unique: index.unique,
            });
        }

        // Store table info
        this.tables.set(tableDef.name, tableInfo);

        // Update schema B-tree
        await this.schemaBTree.insert(tableDef.name, tableMetaPage);

        // Update header
        const header = await this.header.readHeader();
        header.tableCount++;
        await this.header.writeHeader(header);
    }

    private async createBTreeForTable(): Promise<number> {
        const btree = new BTree(this.pager);
        await btree.init();
        return btree.getRootPage();
    }

    async insert(tableName: string, data: Record<string, any>): Promise<void> {
        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Allocate a new page for the record
        const recordPage = await this.pager.allocateNewPage();
        await this.writeRecord(recordPage, data);

        // Insert into primary index
        const primaryKey = this.getPrimaryKey(data, tableInfo.def);
        const btree = new BTree(this.pager);
        btree.setRootPage(tableInfo.dataRoot);
        await btree.insert(primaryKey, recordPage);

        // Insert into secondary indexes
        for (const [indexName, indexInfo] of tableInfo.indexes) {
            const indexKey = this.getIndexKey(data, indexInfo.columns);
            const indexBTree = new BTree(this.pager);
            indexBTree.setRootPage(indexInfo.root);
            await indexBTree.insert(indexKey, recordPage);
        }
    }

    private async writeRecord(page: number, data: Record<string, any>): Promise<void> {
        // Serialize record data
        const buffer = Buffer.alloc(4096);
        let offset = 0;

        // Write record header
        buffer.writeUInt32LE(Object.keys(data).length, offset);
        offset += 4;

        // Write fields
        for (const [key, value] of Object.entries(data)) {
            // Write field name
            buffer.write(key, offset, 'utf8');
            offset += 64; // Fixed length for field names

            // Write field value based on type
            if (typeof value === 'number') {
                buffer.writeUInt8(0, offset); // Type marker for number
                offset += 1;
                buffer.writeDoubleLE(value, offset);
                offset += 8;
            } else if (typeof value === 'string') {
                buffer.writeUInt8(1, offset); // Type marker for string
                offset += 1;
                const strLen = buffer.write(value, offset + 4, 'utf8');
                buffer.writeUInt32LE(strLen, offset);
                offset += 4 + strLen;
            }
        }

        await this.pager.writePage(page, buffer);
    }

    private getPrimaryKey(data: Record<string, any>, tableDef: TableDef): number | string {
        for (const [columnName, column] of Object.entries(tableDef.columns)) {
            if (column.options.primaryKey) {
                return data[columnName];
            }
        }
        throw new Error('No primary key found in table definition');
    }

    private getIndexKey(data: Record<string, any>, columns: string[]): string {
        return columns.map(col => String(data[col])).join('|');
    }

    async find(tableName: string, conditions: Record<string, any>): Promise<Record<string, any>[]> {
        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        const btree = new BTree(this.pager);
        btree.setRootPage(tableInfo.dataRoot);

        // For now, just scan the primary index
        const results: Record<string, any>[] = [];
        await this.scanBTree(btree, async (recordPage) => {
            const record = await this.readRecord(recordPage);
            if (this.matchesConditions(record, conditions)) {
                results.push(record);
            }
        });

        return results;
    }

    private async scanBTree(btree: BTree, callback: (recordPage: number) => Promise<void>): Promise<void> {
        // TODO: Implement B-tree scanning
    }

    private async readRecord(page: number): Promise<Record<string, any>> {
        const buffer = await this.pager.getPage(page);
        let offset = 0;

        // Read record header
        const fieldCount = buffer.readUInt32LE(offset);
        offset += 4;

        const result: Record<string, any> = {};

        // Read fields
        for (let i = 0; i < fieldCount; i++) {
            // Read field name
            const fieldName = buffer.toString('utf8', offset, offset + 64).replace(/\0+$/, '');
            offset += 64;

            // Read field value
            const type = buffer.readUInt8(offset);
            offset += 1;

            if (type === 0) { // Number
                result[fieldName] = buffer.readDoubleLE(offset);
                offset += 8;
            } else if (type === 1) { // String
                const strLen = buffer.readUInt32LE(offset);
                offset += 4;
                result[fieldName] = buffer.toString('utf8', offset, offset + strLen);
                offset += strLen;
            }
        }

        return result;
    }

    private matchesConditions(record: Record<string, any>, conditions: Record<string, any>): boolean {
        return Object.entries(conditions).every(([key, value]) => record[key] === value);
    }

    async close(): Promise<void> {
        await this.pager.close();
    }

    async getTables(): Promise<Record<string, TableDef>> {
        const tables: Record<string, TableDef> = {};
        for (const [tableName, tableInfo] of this.tables.entries()) {
            tables[tableName] = tableInfo.def;
        }
        return tables;
    }

    async dropTable(tableName: string): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Drop all indexes
        for (const [indexName, indexInfo] of tableInfo.indexes) {
            await this.dropIndex(tableName, indexName);
        }

        // Drop the table's B-tree
        // TODO: Implement B-tree deletion and page recycling

        // Remove from schema
        this.tables.delete(tableName);

        // Update header
        const header = await this.header.readHeader();
        header.tableCount--;
        await this.header.writeHeader(header);
    }

    async addColumn(tableName: string, columnName: string, columnDef: ColumnDef): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Add column to schema
        tableInfo.def.columns[columnName] = columnDef;

        // Update all existing records with default value
        // TODO: Implement record update with new column
    }

    async dropColumn(tableName: string, columnName: string): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Check if column exists
        if (!tableInfo.def.columns[columnName]) {
            throw new Error(`Column ${columnName} not found in table ${tableName}`);
        }

        // Check if column is part of any index
        for (const [indexName, indexInfo] of tableInfo.indexes) {
            if (indexInfo.columns.includes(columnName)) {
                throw new Error(`Cannot drop column ${columnName} as it is used in index ${indexName}`);
            }
        }

        // Remove column from schema
        delete tableInfo.def.columns[columnName];

        // Update all records to remove the column
        // TODO: Implement record update to remove column
    }

    async modifyColumn(tableName: string, columnName: string, newDef: ColumnDef): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Check if column exists
        if (!tableInfo.def.columns[columnName]) {
            throw new Error(`Column ${columnName} not found in table ${tableName}`);
        }

        // Update column definition
        tableInfo.def.columns[columnName] = newDef;

        // Update all records to convert data to new type if needed
        // TODO: Implement record update with type conversion
    }

    async createIndex(tableName: string, indexDef: { name: string; columns: string[]; unique: boolean }): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Check if index already exists
        if (tableInfo.indexes.has(indexDef.name)) {
            throw new Error(`Index ${indexDef.name} already exists on table ${tableName}`);
        }

        // Validate columns exist
        for (const column of indexDef.columns) {
            if (!tableInfo.def.columns[column]) {
                throw new Error(`Column ${column} not found in table ${tableName}`);
            }
        }

        // Create new B-tree for index
        const indexRoot = await this.createBTreeForTable();
        tableInfo.indexes.set(indexDef.name, {
            root: indexRoot,
            columns: indexDef.columns,
            unique: indexDef.unique,
        });

        // Add index to table definition
        tableInfo.def.indexes.push({
            name: indexDef.name,
            columns: indexDef.columns,
            unique: indexDef.unique,
        });

        // Build index by scanning all records
        // TODO: Implement index building from existing records
    }

    async dropIndex(tableName: string, indexName: string): Promise<void> {
        if (!this.schemaBTree) {
            throw new Error('Database not initialized');
        }

        const tableInfo = this.tables.get(tableName);
        if (!tableInfo) {
            throw new Error(`Table ${tableName} not found`);
        }

        // Check if index exists
        if (!tableInfo.indexes.has(indexName)) {
            throw new Error(`Index ${indexName} not found on table ${tableName}`);
        }

        // Remove index from table info
        tableInfo.indexes.delete(indexName);

        // Remove index from table definition
        tableInfo.def.indexes = tableInfo.def.indexes.filter(idx => idx.name !== indexName);

        // TODO: Implement B-tree deletion and page recycling
    }
}

interface TableInfo {
    def: TableDef;
    dataRoot: number;
    indexes: Map<string, IndexInfo>;
}

interface IndexInfo {
    root: number;
    columns: string[];
    unique: boolean;
}