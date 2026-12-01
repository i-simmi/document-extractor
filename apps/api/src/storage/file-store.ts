import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Original uploads, named by content hash so the same bytes are only stored once. */
export class FileStore {
  constructor(private readonly dir: string) {}

  /** Writes the file unless one with this key exists. Returns the key. */
  async save(key: string, bytes: Uint8Array): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, key), bytes, { flag: "wx" }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      },
    );
    return key;
  }

  read(key: string): Promise<Buffer> {
    return readFile(join(this.dir, key));
  }
}
