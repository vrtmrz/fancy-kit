import { expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { createSqliteFileValueStore } from "../src/sqlite/index.js";
import { sqliteFileOperations, sqliteFileUri } from "../src/sqlite/manager.js";

it.each([
  "C:\\notes #1\\日本語 %23.sqlite",
  "\\\\server\\share\\notes #1\\日本語 %23.sqlite",
])("preserves the Windows namespace and literal filename in the SQLite URI for %s", path => {
  const uri = sqliteFileUri(path, true);
  const [filename, query] = uri.split("?");
  expect(filename.startsWith("file:")).toBe(true);
  expect(decodeURIComponent(filename.slice(5))).toBe(win32.toNamespacedPath(path));
  const options = new URLSearchParams(query);
  expect(options.get("mode")).toBe("rw");
  expect(options.get("vfs")).toBe("win32-longpath");
});

// The default SQLite Windows VFS also has a 1,040-byte path buffer.
const lengths = process.platform === "win32" ? [253, 310, 1100] : [253, 310];
it.each(lengths)("creates and reopens a managed database with a %i-character path", async length => {
  const root = mkdtempSync(join(tmpdir(), "kit-path-"));
  try {
    // At 253 characters the database fits in MAX_PATH but its initial rollback journal does not.
    const name = "state # %23 日本語.sqlite";
    let parent = root;
    while (join(parent, name).length < length) {
      const remaining = length - join(parent, name).length;
      parent = join(parent, "d".repeat(Math.min(64, Math.max(1, remaining - 1))));
    }
    mkdirSync(parent, { recursive: true });
    const filePath = join(parent, name);
    expect(filePath.length).toBeGreaterThanOrEqual(length);
    expect(() => sqliteFileOperations.open(filePath)).toThrow();
    expect(existsSync(filePath)).toBe(false);

    const store = createSqliteFileValueStore({ filePath, prefix: "" });
    try {
      await store.setValue("checkpoint", "saved");
      expect(existsSync(filePath)).toBe(true);
    } finally {
      await store.dispose();
    }

    const reopened = createSqliteFileValueStore({ filePath, prefix: "" });
    try {
      expect(await reopened.getValue("checkpoint")).toBe("saved");
    } finally {
      await reopened.dispose();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
