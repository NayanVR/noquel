import { Buffer } from 'node:buffer';
import type { Pager } from './pager';

const NODE_TYPE_LEAF = 0;
const NODE_TYPE_INTERNAL = 1;
const MAX_KEYS = 100; // Optimized for 4KB pages

type NodeType = typeof NODE_TYPE_LEAF | typeof NODE_TYPE_INTERNAL;

interface BTreeNode {
    type: NodeType;
    numKeys: number;
    keys: (number | string)[];
    values: number[]; // Page numbers for internal nodes, row IDs for leaf nodes
    next?: number; // Next leaf node for range queries
}

export class BTree {
    private rootPage: number = 0;

    constructor(private pager: Pager) { }

    async init(): Promise<void> {
        // Create root node if doesn't exist
        const page = await this.pager.allocateNewPage();
        this.rootPage = page;
        await this.writeNode(page, {
            type: NODE_TYPE_LEAF,
            numKeys: 0,
            keys: [],
            values: [],
        });
    }

    getRootPage(): number {
        return this.rootPage;
    }

    setRootPage(page: number): void {
        this.rootPage = page;
    }

    private async readNode(page: number): Promise<BTreeNode> {
        const buffer = await this.pager.getPage(page);
        return this.deserializeNode(buffer);
    }

    private async writeNode(page: number, node: BTreeNode): Promise<void> {
        const buffer = this.serializeNode(node);
        await this.pager.writePage(page, buffer);
    }

    private serializeNode(node: BTreeNode): Buffer {
        const buffer = Buffer.alloc(4096); // PAGE_SIZE
        let offset = 0;

        // Write header
        buffer.writeUInt8(node.type, offset);
        offset += 1;
        buffer.writeUInt16LE(node.numKeys, offset);
        offset += 2;
        if (node.next !== undefined) {
            buffer.writeUInt32LE(node.next, offset);
        }
        offset += 4;

        // Write keys and values
        for (let i = 0; i < node.numKeys; i++) {
            const key = node.keys[i];
            if (key === undefined) continue;

            if (typeof key === 'string') {
                buffer.write(key, offset, 'utf8');
                offset += 256; // Fixed length for string keys
            } else {
                buffer.writeInt32LE(key, offset);
                offset += 4;
            }

            const value = node.values[i];
            if (value !== undefined) {
                buffer.writeUInt32LE(value, offset);
            }
            offset += 4;
        }

        return buffer;
    }

    private deserializeNode(buffer: Buffer): BTreeNode {
        let offset = 0;
        const type = buffer.readUInt8(offset) as NodeType;
        offset += 1;
        const numKeys = buffer.readUInt16LE(offset);
        offset += 2;
        const next = buffer.readUInt32LE(offset);
        offset += 4;

        const keys: (number | string)[] = [];
        const values: number[] = [];

        for (let i = 0; i < numKeys; i++) {
            // Assuming numeric keys for now
            const key = buffer.readInt32LE(offset);
            offset += 4;
            const value = buffer.readUInt32LE(offset);
            offset += 4;
            if (key !== undefined) {
                keys.push(key);
            }
            if (value !== undefined) {
                values.push(value);
            }
        }

        return {
            type,
            numKeys,
            keys,
            values,
            next: next > 0 ? next : undefined,
        };
    }

    async insert(key: number | string, value: number): Promise<void> {
        const result = await this.insertRecursive(this.rootPage, key, value);
        if (result) {
            // Root was split, create new root
            const newRoot = await this.pager.allocateNewPage();
            await this.writeNode(newRoot, {
                type: NODE_TYPE_INTERNAL,
                numKeys: 1,
                keys: [result.key],
                values: [this.rootPage, result.rightPage],
            });
            this.rootPage = newRoot;
        }
    }

    private async insertRecursive(
        page: number,
        key: number | string,
        value: number
    ): Promise<{ key: number | string; rightPage: number } | null> {
        const node = await this.readNode(page);

        if (node.type === NODE_TYPE_LEAF) {
            if (node.numKeys < MAX_KEYS) {
                // Insert into current node
                let insertPos = node.numKeys;
                while (insertPos > 0) {
                    const prevKey = node.keys[insertPos - 1];
                    if (prevKey !== undefined && this.compareKeys(prevKey, key) > 0) {
                        node.keys[insertPos] = prevKey;
                        const prevValue = node.values[insertPos - 1];
                        if (prevValue !== undefined) {
                            node.values[insertPos] = prevValue;
                        }
                        insertPos--;
                    } else {
                        break;
                    }
                }
                node.keys[insertPos] = key;
                node.values[insertPos] = value;
                node.numKeys++;
                await this.writeNode(page, node);
                return null;
            } else {
                // Split leaf node
                return await this.splitLeafNode(page, node, key, value);
            }
        } else {
            // Internal node
            let childIndex = 0;
            while (childIndex < node.numKeys) {
                const nodeKey = node.keys[childIndex];
                if (nodeKey !== undefined && this.compareKeys(nodeKey, key) <= 0) {
                    childIndex++;
                } else {
                    break;
                }
            }
            const childPage = node.values[childIndex];
            if (childPage === undefined) {
                throw new Error('Invalid B-tree structure: missing child page');
            }
            const result = await this.insertRecursive(childPage, key, value);

            if (result === null) {
                return null;
            }

            if (node.numKeys < MAX_KEYS) {
                // Insert into current node
                let insertPos = node.numKeys;
                while (insertPos > childIndex) {
                    const prevKey = node.keys[insertPos - 1];
                    if (prevKey !== undefined) {
                        node.keys[insertPos] = prevKey;
                    }
                    const prevValue = node.values[insertPos];
                    if (prevValue !== undefined) {
                        node.values[insertPos + 1] = prevValue;
                    }
                    insertPos--;
                }
                node.keys[childIndex] = result.key;
                node.values[childIndex + 1] = result.rightPage;
                node.numKeys++;
                await this.writeNode(page, node);
                return null;
            } else {
                // Split internal node
                return await this.splitInternalNode(page, node, result.key, result.rightPage, childIndex);
            }
        }
    }

    private async splitLeafNode(
        page: number,
        node: BTreeNode,
        key: number | string,
        value: number
    ): Promise<{ key: number | string; rightPage: number }> {
        const newPage = await this.pager.allocateNewPage();
        const midPoint = Math.floor(MAX_KEYS / 2);

        // Create new right node
        const rightNode: BTreeNode = {
            type: NODE_TYPE_LEAF,
            numKeys: MAX_KEYS - midPoint,
            keys: node.keys.slice(midPoint),
            values: node.values.slice(midPoint),
            next: node.next,
        };

        // Update left node
        node.numKeys = midPoint;
        node.keys = node.keys.slice(0, midPoint);
        node.values = node.values.slice(0, midPoint);
        node.next = newPage;

        // Insert new key-value pair
        const splitKey = rightNode.keys[0];
        if (splitKey !== undefined && this.compareKeys(key, splitKey) < 0) {
            await this.insertRecursive(page, key, value);
        } else {
            await this.insertRecursive(newPage, key, value);
        }

        await this.writeNode(page, node);
        await this.writeNode(newPage, rightNode);

        return {
            key: splitKey ?? key, // Fallback to the new key if splitKey is undefined
            rightPage: newPage,
        };
    }

    private async splitInternalNode(
        page: number,
        node: BTreeNode,
        key: number | string,
        rightChild: number,
        insertPos: number
    ): Promise<{ key: number | string; rightPage: number }> {
        const newPage = await this.pager.allocateNewPage();
        const midPoint = Math.floor(MAX_KEYS / 2);

        // Create new right node
        const rightNode: BTreeNode = {
            type: NODE_TYPE_INTERNAL,
            numKeys: MAX_KEYS - midPoint - 1,
            keys: node.keys.slice(midPoint + 1),
            values: node.values.slice(midPoint + 1),
        };

        // Get middle key that will be pushed up
        const midKey = node.keys[midPoint];
        if (midKey === undefined) {
            throw new Error('Invalid B-tree structure: missing middle key');
        }

        // Update left node
        node.numKeys = midPoint;
        node.keys = node.keys.slice(0, midPoint);
        node.values = node.values.slice(0, midPoint + 1);

        // Insert new key-value pair
        if (insertPos <= midPoint) {
            await this.insertRecursive(page, key, rightChild);
        } else {
            await this.insertRecursive(newPage, key, rightChild);
        }

        await this.writeNode(page, node);
        await this.writeNode(newPage, rightNode);

        return {
            key: midKey,
            rightPage: newPage,
        };
    }

    private compareKeys(a: number | string, b: number | string): number {
        if (typeof a === 'number' && typeof b === 'number') {
            return a - b;
        }
        return String(a).localeCompare(String(b));
    }

    async find(key: number | string): Promise<number | null> {
        return this.findRecursive(this.rootPage, key);
    }

    private async findRecursive(page: number, key: number | string): Promise<number | null> {
        const node = await this.readNode(page);

        if (node.type === NODE_TYPE_LEAF) {
            for (let i = 0; i < node.numKeys; i++) {
                const nodeKey = node.keys[i];
                const nodeValue = node.values[i];
                if (nodeKey !== undefined && nodeValue !== undefined && this.compareKeys(nodeKey, key) === 0) {
                    return nodeValue;
                }
            }
            return null;
        } else {
            let childIndex = 0;
            while (childIndex < node.numKeys) {
                const nodeKey = node.keys[childIndex];
                if (nodeKey !== undefined && this.compareKeys(nodeKey, key) <= 0) {
                    childIndex++;
                } else {
                    break;
                }
            }
            const childPage = node.values[childIndex];
            if (childPage === undefined) {
                return null;
            }
            return this.findRecursive(childPage, key);
        }
    }
}