import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

type Inventory = { bytes: number; entries: number; sha256: string };

export function sameInventory(a: Inventory, b: Record<string, unknown>): boolean {
  return a.sha256 === b.sha256 && a.entries === b.entries && a.bytes === b.bytes;
}

// Match the producer's sorted directory walk and Python json.dumps row encoding.
// An xcresulttool read can add just one top-level SQLite index. Hash it for the
// keep record, but never use that derived index to obtain test or image evidence.
export async function resultInventories(root: string, copyTo?: string) {
  const device = (await lstat(root)).dev;
  const complete = createHash("sha256");
  const producer = createHash("sha256");
  let bytes = 0, entries = 0, indexBytes = 0;
  if (copyTo) await mkdir(copyTo, { mode: 0o700 });

  async function walk(parent: string): Promise<void> {
    const dirs: string[] = [];
    for (const name of (await readdir(path.join(root, parent))).sort()) {
      const relative = path.join(parent, name);
      const source = path.join(root, relative);
      const stat = await lstat(source);
      if (stat.dev !== device || stat.uid !== process.getuid?.() || ++entries > 250000) {
        throw new Error("unsafe simulator result inventory");
      }
      const isIndex = relative === "database.sqlite3";
      const row: Array<string | number> = [relative];
      if (stat.isDirectory() && !isIndex) {
        row.push("dir");
        dirs.push(relative);
        if (copyTo) await mkdir(path.join(copyTo, relative), { mode: 0o700 });
      } else {
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > 256 * 1024 ** 2 || bytes + stat.size > 1024 ** 3) {
          throw new Error("unexpected simulator result entry");
        }
        const fd = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const actual = await fd.stat();
          if (actual.dev !== device || actual.ino !== stat.ino || actual.size !== stat.size) {
            throw new Error("simulator result changed during inventory");
          }
          const data = await fd.readFile();
          if (data.length !== stat.size) throw new Error("simulator result size changed");
          bytes += data.length;
          row.push("file", data.length, createHash("sha256").update(data).digest("hex"));
          if (isIndex) {
            if (!data.subarray(0, 16).equals(Buffer.from("SQLite format 3\0"))) {
              throw new Error("invalid xcresulttool index");
            }
            indexBytes = data.length;
          } else if (copyTo) {
            await writeFile(path.join(copyTo, relative), data, { flag: "wx", mode: 0o600 });
          }
        } finally {
          await fd.close();
        }
      }
      const encoded = "[" + row.map((item) => JSON.stringify(item)
        .replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))).join(", ") + "]\n";
      complete.update(encoded);
      if (!isIndex) producer.update(encoded);
    }
    for (const dir of dirs) await walk(dir);
  }

  await walk("");
  return {
    current: { bytes, entries, sha256: complete.digest("hex") },
    original: { bytes: bytes - indexBytes, entries: entries - (indexBytes ? 1 : 0), sha256: producer.digest("hex") },
    hasIndex: indexBytes !== 0,
  };
}
