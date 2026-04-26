import { Buffer } from 'node:buffer';
import type { Pager } from './pager';

const MAGIC_NUMBER = 0x4E51444200; // "NQDB\0" in hex
const CURRENT_VERSION = 1;

interface DatabaseHeader {
    magicNumber: number;
    version: number;
    schemaRoot: number; // Page number of the schema B-tree root
    freeListHead: number; // First page in the free list
    tableCount: number;
}

export class HeaderManager {
    constructor(private pager: Pager) { }

    async init(): Promise<void> {
        const header: DatabaseHeader = {
            magicNumber: MAGIC_NUMBER,
            version: CURRENT_VERSION,
            schemaRoot: 0,
            freeListHead: 0,
            tableCount: 0,
        };
        await this.writeHeader(header);
    }

    async readHeader(): Promise<DatabaseHeader> {
        const buffer = await this.pager.getPage(0);
        return this.deserializeHeader(buffer);
    }

    async writeHeader(header: DatabaseHeader): Promise<void> {
        const buffer = this.serializeHeader(header);
        await this.pager.writePage(0, buffer);
    }

    private serializeHeader(header: DatabaseHeader): Buffer {
        const buffer = Buffer.alloc(4096); // PAGE_SIZE
        let offset = 0;

        buffer.writeBigInt64LE(BigInt(header.magicNumber), offset);
        offset += 8;
        buffer.writeUInt32LE(header.version, offset);
        offset += 4;
        buffer.writeUInt32LE(header.schemaRoot, offset);
        offset += 4;
        buffer.writeUInt32LE(header.freeListHead, offset);
        offset += 4;
        buffer.writeUInt32LE(header.tableCount, offset);

        return buffer;
    }

    private deserializeHeader(buffer: Buffer): DatabaseHeader {
        let offset = 0;

        const header: DatabaseHeader = {
            magicNumber: Number(buffer.readBigInt64LE(offset)),
            version: 0,
            schemaRoot: 0,
            freeListHead: 0,
            tableCount: 0,
        };
        offset += 8;

        header.version = buffer.readUInt32LE(offset);
        offset += 4;
        header.schemaRoot = buffer.readUInt32LE(offset);
        offset += 4;
        header.freeListHead = buffer.readUInt32LE(offset);
        offset += 4;
        header.tableCount = buffer.readUInt32LE(offset);

        if (header.magicNumber !== MAGIC_NUMBER) {
            throw new Error('Invalid database file format');
        }

        if (header.version > CURRENT_VERSION) {
            throw new Error('Database file version is newer than supported');
        }

        return header;
    }
}