import { LRUCache } from 'lru-cache';
import { Buffer } from 'node:buffer';
import { existsSync } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { open } from 'node:fs/promises';

const PAGE_SIZE = 4096; // 4KB pages

export class Pager {
    private file: FileHandle | null = null;
    private cache: LRUCache<number, Buffer>;
    private fileSize: number = 0;

    constructor(private filename: string) {
        this.cache = new LRUCache<number, Buffer>({
            max: 1000, // Maximum 1000 pages in cache as per requirements
        });
    }

    async init() {
        const exists = existsSync(this.filename);
        this.file = await open(this.filename, exists ? 'r+' : 'w+');
        const stats = await this.file.stat();
        this.fileSize = stats.size;
    }

    async getPage(pageNum: number): Promise<Buffer> {
        if (!this.file) {
            throw new Error('Database file not initialized');
        }

        const cached = this.cache.get(pageNum);
        if (cached) {
            return cached;
        }

        const buffer = Buffer.alloc(PAGE_SIZE);
        const offset = pageNum * PAGE_SIZE;

        if (offset < this.fileSize) {
            await this.file.read(buffer, 0, PAGE_SIZE, offset);
        }

        this.cache.set(pageNum, buffer);
        return buffer;
    }

    async writePage(pageNum: number, data: Buffer): Promise<void> {
        if (!this.file) {
            throw new Error('Database file not initialized');
        }

        const offset = pageNum * PAGE_SIZE;
        await this.file.write(data, 0, PAGE_SIZE, offset);
        this.cache.set(pageNum, data);

        if (offset + PAGE_SIZE > this.fileSize) {
            this.fileSize = offset + PAGE_SIZE;
        }
    }

    async allocateNewPage(): Promise<number> {
        const pageNum = Math.ceil(this.fileSize / PAGE_SIZE);
        const newPage = Buffer.alloc(PAGE_SIZE);
        await this.writePage(pageNum, newPage);
        return pageNum;
    }

    async sync(): Promise<void> {
        if (this.file) {
            await this.file.sync();
        }
    }

    async close(): Promise<void> {
        if (this.file) {
            await this.sync();
            await this.file.close();
            this.file = null;
        }
    }
}