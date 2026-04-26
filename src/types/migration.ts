import type { TableDef } from './schema';

export interface MigrationMetadata {
    version: string;
    timestamp: number;
    description: string;
    previousVersion: string | null;
    hash: string; // Hash of the schema definition for integrity checking
}

export interface SchemaVersion {
    metadata: MigrationMetadata;
    tables: Record<string, TableDef>;
}

export interface MigrationHistory {
    currentVersion: string;
    versions: Record<string, MigrationMetadata>;
}

export interface MigrationOperation {
    type: 'createTable' | 'dropTable' | 'addColumn' | 'dropColumn' | 'modifyColumn' | 'createIndex' | 'dropIndex';
    table: string;
    details: Record<string, any>;
}

export interface MigrationPlan {
    targetVersion: string;
    operations: MigrationOperation[];
    rollbackOperations: MigrationOperation[];
}

export interface MigrationResult {
    success: boolean;
    appliedOperations: MigrationOperation[];
    error?: Error;
    rollbackNeeded: boolean;
}