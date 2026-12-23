import fs from "node:fs";
import path from "node:path";
import type { ConversationDocument } from "../../types";
import type { IMemoryStore } from "./types";

const FLUSH_DELAY_MS = 100;

export class LocalFileMemoryStore implements IMemoryStore {
  private filePath: string;
  /** File contents, held only while in use or unsaved so RAM does not grow with stored channels. */
  private entries: Map<string, ConversationDocument> | null = null;
  private loading: Promise<Map<string, ConversationDocument>> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private hasUnsavedChanges = false;
  private activeOperations = 0;
  private saveTimeout: NodeJS.Timeout | null = null;

  constructor(customPath?: string) {
    this.filePath =
      customPath || path.resolve(process.cwd(), ".data", "conversations.json");
  }

  private getKey(botId: string, channelId: string): string {
    return `${botId}_${channelId}`;
  }

  /**
   * Returns the entries being edited, reading the file when none are held.
   * Unparseable content counts as empty; other read errors reject.
   */
  private async loadEntries(): Promise<Map<string, ConversationDocument>> {
    if (this.entries) return this.entries;

    this.loading ??= this.readEntries().finally(() => {
      this.loading = null;
    });
    const loaded = await this.loading;
    this.entries ??= loaded;
    return this.entries;
  }

  private async readEntries(): Promise<Map<string, ConversationDocument>> {
    if (!fs.existsSync(this.filePath)) return new Map();

    const fileContent = await fs.promises.readFile(this.filePath, "utf-8");
    if (!fileContent.trim()) return new Map();

    try {
      const parsed: Record<string, ConversationDocument> =
        JSON.parse(fileContent);
      return new Map(Object.entries(parsed));
    } catch (error) {
      console.error(
        `[LocalFileMemoryStore] Failed to parse store ${this.filePath}`,
        error,
      );
      return new Map();
    }
  }

  /** Writes unsaved changes, then releases the entries unless they are in use again. */
  private async flush(): Promise<void> {
    if (this.entries && this.hasUnsavedChanges) {
      this.hasUnsavedChanges = false;
      await this.persist(this.entries);
    }
    if (!this.hasUnsavedChanges && this.activeOperations === 0) {
      this.entries = null;
    }
  }

  private async persist(
    entries: ReadonlyMap<string, ConversationDocument>,
  ): Promise<void> {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        await fs.promises.mkdir(dir, { recursive: true });
      }

      await fs.promises.writeFile(
        this.filePath,
        JSON.stringify(Object.fromEntries(entries), null, 2),
        "utf-8",
      );
    } catch (error) {
      console.error(
        `[LocalFileMemoryStore] Failed to persist conversations to ${this.filePath}`,
        error,
      );
      this.hasUnsavedChanges = true;
    }
  }

  private scheduleFlush(): void {
    if (this.saveTimeout) return;

    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      this.writing = this.writing.then(() => this.flush());
    }, FLUSH_DELAY_MS);
  }

  /** Runs an operation on the entries, keeping them held until it finishes. */
  private async withEntries<T>(
    operation: (entries: Map<string, ConversationDocument>) => T,
  ): Promise<T> {
    this.activeOperations += 1;
    try {
      return operation(await this.loadEntries());
    } finally {
      this.activeOperations -= 1;
      this.scheduleFlush();
    }
  }

  async get(
    botId: string,
    channelId: string,
  ): Promise<ConversationDocument | null> {
    const key = this.getKey(botId, channelId);
    return await this.withEntries((entries) => entries.get(key) ?? null);
  }

  async set(
    botId: string,
    channelId: string,
    data: ConversationDocument,
  ): Promise<void> {
    await this.withEntries((entries) => {
      entries.set(this.getKey(botId, channelId), data);
      this.hasUnsavedChanges = true;
    });
  }

  async delete(botId: string, channelId: string): Promise<void> {
    await this.withEntries((entries) => {
      entries.delete(this.getKey(botId, channelId));
      this.hasUnsavedChanges = true;
    });
  }

  async clearAll(botId?: string): Promise<void> {
    await this.withEntries((entries) => {
      for (const [key, doc] of [...entries]) {
        if (!botId || doc.botId === botId || key.startsWith(`${botId}_`)) {
          entries.delete(key);
        }
      }
      this.hasUnsavedChanges = true;
    });
  }
}
