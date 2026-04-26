import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { MigrationHistory, MigrationMetadata, SchemaVersion } from '../types/migration';
import type { TableDef } from '../types/schema';

export class VersionManager {
    private historyPath: string;
    private versionsPath: string;
    private history: MigrationHistory;
    private lastVersion: string = '';

    constructor(private basePath: string) {
        this.versionsPath = join(basePath, 'versions');
        this.historyPath = join(basePath, 'migration-history.json');
        this.ensureDirectories();
        this.history = this.loadHistory();
    }

    private ensureDirectories() {
        if (!existsSync(this.basePath)) {
            mkdirSync(this.basePath, { recursive: true });
        }
        if (!existsSync(this.versionsPath)) {
            mkdirSync(this.versionsPath);
        }
    }

    private loadHistory(): MigrationHistory {
        if (existsSync(this.historyPath)) {
            const content = readFileSync(this.historyPath, 'utf-8');
            return JSON.parse(content);
        }
        return {
            currentVersion: '',
            versions: {}
        };
    }

    private saveHistory() {
        writeFileSync(this.historyPath, JSON.stringify(this.history, null, 2));
    }

    private generateHash(tables: Record<string, TableDef>): string {
        const content = JSON.stringify(tables);
        return createHash('sha256').update(content).digest('hex');
    }

    private generateVersion(): string {
        const timestamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);

        // If this version would be the same as the last one, add a sequence number
        if (timestamp === this.lastVersion.slice(0, 14)) {
            const currentSeq = parseInt(this.lastVersion.slice(14)) || 0;
            return `${timestamp}${(currentSeq + 1).toString().padStart(3, '0')}`;
        }

        this.lastVersion = timestamp;
        return timestamp;
    }

    async saveVersion(tables: Record<string, TableDef>, description: string): Promise<string> {
        const version = this.generateVersion();
        const hash = this.generateHash(tables);

        const metadata: MigrationMetadata = {
            version,
            timestamp: Date.now(),
            description,
            previousVersion: this.history.currentVersion || null,
            hash
        };

        const schemaVersion: SchemaVersion = {
            metadata,
            tables
        };

        // Save version file
        const versionPath = join(this.versionsPath, `${version}.json`);
        writeFileSync(versionPath, JSON.stringify(schemaVersion, null, 2));

        // Update history
        this.history.versions[version] = metadata;
        this.history.currentVersion = version;
        this.saveHistory();

        return version;
    }

    async loadVersion(version: string): Promise<SchemaVersion | null> {
        const versionPath = join(this.versionsPath, `${version}.json`);
        if (!existsSync(versionPath)) {
            return null;
        }

        const content = readFileSync(versionPath, 'utf-8');
        return JSON.parse(content);
    }

    getCurrentVersion(): string {
        return this.history.currentVersion;
    }

    getVersionHistory(): MigrationMetadata[] {
        return Object.values(this.history.versions)
            .sort((a, b) => b.timestamp - a.timestamp);
    }

    async verifySchemaIntegrity(tables: Record<string, TableDef>): Promise<boolean> {
        if (!this.history.currentVersion) {
            return true; // No version to verify against
        }

        const currentVersion = await this.loadVersion(this.history.currentVersion);
        if (!currentVersion) {
            return false;
        }

        const currentHash = this.generateHash(tables);
        return currentHash === currentVersion.metadata.hash;
    }

    getPreviousVersion(version: string): string | null {
        const metadata = this.history.versions[version];
        return metadata ? metadata.previousVersion : null;
    }

    async restoreVersion(version: string): Promise<void> {
        const targetVersion = this.history.versions[version];
        if (!targetVersion) {
            throw new Error(`Version ${version} not found`);
        }

        this.history.currentVersion = version;
        this.saveHistory();
    }
}