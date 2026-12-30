import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { fileMarker, joinImages, splitImages } from "@hive/shared";
import { HiveDb } from "../db";
import { HttpError } from "../hive";
import { TINY_PNG, tinyPdf } from "../testing";
import { GONE, ImageStore, NOT_AN_IMAGE, ORIGINAL_NOT_AN_IMAGE, PENDING_MS, pdfInlineCheck, safeFileName, sniffFile, sniffImage } from "./store";

function setup(now = () => Date.now()) {
  const db = new HiveDb(":memory:");
  const dir = join(mkdtempSync(join(tmpdir(), "hive-images-test-")), "images");
  const store = new ImageStore({ db, dir, now, log: () => {} });
  return { db, dir, store };
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x24, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const PDF = Buffer.from("%PDF-1.7\n%âãÏÓ\n", "latin1");

function refusal(fn: () => unknown): { status: number; message: string } {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    return { status: (error as HttpError).status, message: (error as HttpError).message };
  }
  throw new Error("It wasn't refused");
}

describe("sniffImage", () => {
  it("reads the four types from their first bytes and nothing else", () => {
    expect(sniffImage(TINY_PNG)).toBe("image/png");
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(GIF)).toBe("image/gif");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(PDF)).toBeNull();
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WAVE"))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

describe("ImageStore", () => {
  it("stores an upload as a pending file and row, and reads it back", () => {
    const { db, dir, store } = setup();
    const { id, mediaType } = store.add(TINY_PNG);
    expect(mediaType).toBe("image/png");
    expect(readFileSync(join(dir, `${id}.png`))).toEqual(TINY_PNG);
    expect(db.getImage(id)).toMatchObject({ owner: null, mediaType: "image/png", bytes: TINY_PNG.length });
    expect(store.read(id)).toEqual({ mediaType: "image/png", bytes: TINY_PNG });
    expect(store.read("not-a-uuid")).toBeNull();
    expect(store.read("0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f")).toBeNull();
  });

  it("refuses a PDF's bytes with 415 and anything over 3.75 MiB with 413, storing nothing", () => {
    const { db, store } = setup();
    expect(refusal(() => store.add(PDF))).toEqual({ status: 415, message: NOT_AN_IMAGE });
    const big = Buffer.concat([TINY_PNG, Buffer.alloc(3_932_160)]);
    expect(refusal(() => store.add(big)).status).toBe(413);
    expect(db.imageIds().size).toBe(0);
    // Exactly at the limit still goes in.
    const atLimit = Buffer.concat([TINY_PNG, Buffer.alloc(3_932_160 - TINY_PNG.length)]);
    expect(store.add(atLimit).mediaType).toBe("image/png");
  });

  it("claims pending images and its own, and refuses another owner's or an unknown id", () => {
    const { db, store } = setup();
    const a = store.add(TINY_PNG).id;
    const b = store.add(TINY_PNG).id;
    const card = { kind: "card" as const, id: "card-1" };
    store.claim(joinImages("Look", [a]), card);
    expect(db.getImage(a)!.owner).toEqual(card);
    // Its own again (an Edit) and a pending one together.
    store.claim(joinImages("Again", [a, b]), card);
    expect(db.getImage(b)!.owner).toEqual(card);

    const c = store.add(TINY_PNG).id;
    // Another owner's image refuses the whole text: the pending one with it stays pending.
    expect(refusal(() => store.claim(joinImages("", [c, a]), { kind: "chat", id: "chat-1" }))).toEqual({
      status: 400, message: GONE,
    });
    expect(db.getImage(c)!.owner).toBeNull();
    expect(refusal(() => store.claim(joinImages("", ["0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f"]), card)).message).toBe(GONE);
    // Words with no markers claim nothing.
    store.claim("plain words", card);
  });

  it("clones a text's images into independent files owned by the new owner", () => {
    const { db, dir, store } = setup();
    const a = store.add(TINY_PNG).id;
    const chat = { kind: "chat" as const, id: "chat-1" };
    store.claim(joinImages("Here", [a, a]), chat);
    const copy = store.cloneInto(joinImages("Here", [a, a]), { kind: "card", id: "card-1" });
    const ids = [...copy.matchAll(/\[\[image:([0-9a-f-]+)\]\]/g)].map((m) => m[1]!);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]); // the same image twice is cloned once
    expect(ids[0]).not.toBe(a);
    expect(db.getImage(ids[0]!)!.owner).toEqual({ kind: "card", id: "card-1" });

    // Deleting the chat leaves the card's copy whole.
    db.db.prepare("INSERT INTO projects (id, name, path, created_at) VALUES ('p', 'P', '/p', 'x')").run();
    db.db.prepare(
      "INSERT INTO chats (id, project_id, title, session_id, created_at, updated_at) VALUES ('chat-1', 'p', 'T', 's', 'x', 'x')",
    ).run();
    store.unlink(db.deleteChat("chat-1"));
    expect(existsSync(join(dir, `${a}.png`))).toBe(false);
    expect(store.read(a)).toBeNull();
    expect(store.read(ids[0]!)).toEqual({ mediaType: "image/png", bytes: TINY_PNG });
  });

  it("deleteCards drops a card's image rows and gives their ids to unlink", () => {
    const { db, dir, store } = setup();
    db.db.prepare("INSERT INTO projects (id, name, path, created_at) VALUES ('p', 'P', '/p', 'x')").run();
    db.db.prepare(
      "INSERT INTO cards (id, project_id, title, idea_text, lane, state, created_at) VALUES ('c1', 'p', 'T', 'x', 'ideas', 'needs-you', 'x')",
    ).run();
    const a = store.add(TINY_PNG).id;
    const other = store.add(TINY_PNG).id;
    store.claim(joinImages("", [a]), { kind: "card", id: "c1" });
    store.claim(joinImages("", [other]), { kind: "card", id: "c2" });
    const gone = db.deleteCards(["c1"]);
    expect(gone).toEqual([a]);
    store.unlink(gone);
    expect(existsSync(join(dir, `${a}.png`))).toBe(false);
    expect(db.getImage(a)).toBeNull();
    expect(store.read(other)).not.toBeNull();
  });

  it("sweeps pending images older than 24 hours, and at startup files with no row", () => {
    let now = Date.parse("2026-12-14T10:00:00Z");
    const { db, dir, store } = setup(() => now);
    const old = store.add(TINY_PNG).id;
    db.db.prepare("UPDATE images SET created_at = ? WHERE id = ?").run(new Date(now - PENDING_MS - 1000).toISOString(), old);
    const owned = store.add(TINY_PNG).id;
    db.db.prepare("UPDATE images SET created_at = ? WHERE id = ?").run(new Date(now - PENDING_MS - 1000).toISOString(), owned);
    store.claim(joinImages("", [owned]), { kind: "card", id: "c1" });
    const fresh = store.add(TINY_PNG).id;
    const orphan = "9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f";
    writeFileSync(join(dir, orphan), TINY_PNG);
    writeFileSync(join(dir, ".DS_Store"), "x");

    store.sweep();
    expect(db.getImage(old)).toBeNull();
    expect(existsSync(join(dir, `${old}.png`))).toBe(false);
    expect(store.read(owned)).not.toBeNull();
    expect(store.read(fresh)).not.toBeNull();
    expect(existsSync(join(dir, orphan))).toBe(true); // only the startup sweep takes files with no row

    store.sweep(true);
    expect(existsSync(join(dir, orphan))).toBe(false);
    expect(existsSync(join(dir, ".DS_Store"))).toBe(true);
    expect(existsSync(dirname(join(dir, fresh)))).toBe(true);
  });
});

describe("image paths and originals", () => {
  it("adds the original and shrunk columns to a database made before them", () => {
    const file = join(mkdtempSync(join(tmpdir(), "hive-images-old-")), "hive.db");
    const old = new Database(file);
    old.exec(`CREATE TABLE images (id TEXT PRIMARY KEY, owner_kind TEXT, owner_id TEXT, media_type TEXT NOT NULL,
      bytes INTEGER NOT NULL, created_at TEXT NOT NULL, name TEXT, inline INTEGER);
      INSERT INTO images (id, media_type, bytes, created_at) VALUES ('0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f', 'image/png', 3, 'x');`);
    old.close();
    const db = new HiveDb(file);
    expect(db.getImage("0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f")).toMatchObject({ original: null, shrunk: false });
    db.insertImage("1b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f", "image/png", 3, undefined, {
      original: { mediaType: "image/jpeg", bytes: 9 },
    });
    expect(db.getImage("1b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f")).toMatchObject({ original: { mediaType: "image/jpeg", bytes: 9 } });
  });

  const card = { kind: "card" as const, id: "card-1" };
  const ORIGINAL = Buffer.concat([JPEG, Buffer.alloc(5_000_000, 7)]); // bigger than a picture may be

  it("stores the picture as <id>.<ext>, and an original beside it with its type and size", () => {
    const { db, dir, store } = setup();
    const plain = store.add(TINY_PNG).id;
    expect(readdirSync(dir)).toEqual([`${plain}.png`]);
    expect(store.readPath(plain)).toEqual({
      path: join(dir, `${plain}.png`), mediaType: "image/png", bytes: TINY_PNG.length, original: false, shrunk: false,
    });

    const { id } = store.add(TINY_PNG, { original: ORIGINAL });
    expect(readFileSync(join(dir, `${id}.png`))).toEqual(TINY_PNG);
    expect(readFileSync(join(dir, `${id}.original.jpg`))).toEqual(ORIGINAL);
    expect(db.getImage(id)).toMatchObject({ original: { mediaType: "image/jpeg", bytes: ORIGINAL.length }, shrunk: false });
    expect(store.readPath(id)).toEqual({
      path: join(dir, `${id}.original.jpg`), mediaType: "image/jpeg", bytes: ORIGINAL.length, original: true, shrunk: false,
    });
    // The page and the runner still get the picture.
    expect(store.read(id)).toEqual({ mediaType: "image/png", bytes: TINY_PNG });
  });

  it("refuses a bad original with 415 and one over 30 MB with 413, storing nothing", () => {
    const { db, dir, store } = setup();
    expect(refusal(() => store.add(TINY_PNG, { original: PDF }))).toEqual({ status: 415, message: ORIGINAL_NOT_AN_IMAGE });
    const huge = Buffer.concat([TINY_PNG, Buffer.alloc(31_457_281 - TINY_PNG.length)]);
    expect(refusal(() => store.add(TINY_PNG, { original: huge })).status).toBe(413);
    expect(db.imageIds().size).toBe(0);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  it("stores shrunk without an original and ignores it with one", () => {
    const { db, dir, store } = setup();
    const a = store.add(TINY_PNG, { shrunk: true }).id;
    expect(db.getImage(a)).toMatchObject({ original: null, shrunk: true });
    expect(store.readPath(a)).toMatchObject({ path: join(dir, `${a}.png`), original: false, shrunk: true });
    const b = store.add(TINY_PNG, { original: ORIGINAL, shrunk: true }).id;
    expect(db.getImage(b)).toMatchObject({ shrunk: false });
    expect(store.readPath(b)).toMatchObject({ original: true, shrunk: false });
  });

  it("readPath falls back to the picture when the original's file is gone, and is null for a legacy name or a file", () => {
    const { dir, store } = setup();
    const a = store.add(TINY_PNG, { original: ORIGINAL }).id;
    unlinkSync(join(dir, `${a}.original.jpg`));
    expect(store.readPath(a)).toEqual({
      path: join(dir, `${a}.png`), mediaType: "image/png", bytes: TINY_PNG.length, original: false, shrunk: true,
    });
    const legacy = store.add(TINY_PNG).id;
    renameSync(join(dir, `${legacy}.png`), join(dir, legacy));
    expect(store.readPath(legacy)).toBeNull();
    expect(store.read(legacy)).toEqual({ mediaType: "image/png", bytes: TINY_PNG }); // its picture still goes
    expect(store.readPath(store.addFile("a.txt", Buffer.from("hi")).id)).toBeNull();
    expect(store.readPath("0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f")).toBeNull();
    unlinkSync(join(dir, `${a}.png`));
    expect(store.readPath(a)).toBeNull();
  });

  it("clones both files, and marks the clone shrunk when the original won't copy", () => {
    const { db, dir, store } = setup();
    const a = store.add(TINY_PNG, { original: ORIGINAL }).id;
    store.claim(joinImages("", [a]), { kind: "chat", id: "chat-1" });
    const copy = /\[\[image:([0-9a-f-]+)\]\]/.exec(store.cloneInto(joinImages("", [a]), card))![1]!;
    expect(readFileSync(join(dir, `${copy}.png`))).toEqual(TINY_PNG);
    expect(readFileSync(join(dir, `${copy}.original.jpg`))).toEqual(ORIGINAL);
    expect(db.getImage(copy)).toMatchObject({ owner: card, original: { mediaType: "image/jpeg" }, shrunk: false });

    unlinkSync(join(dir, `${a}.original.jpg`));
    const second = /\[\[image:([0-9a-f-]+)\]\]/.exec(store.cloneInto(joinImages("", [a]), card))![1]!;
    expect(existsSync(join(dir, `${second}.png`))).toBe(true);
    expect(db.getImage(second)).toMatchObject({ original: null, shrunk: true });
    expect(store.readPath(second)).toMatchObject({ original: false, shrunk: true });
  });

  it("unlink removes the picture, the original and a legacy name", () => {
    const { db, dir, store } = setup();
    const a = store.add(TINY_PNG, { original: ORIGINAL }).id;
    writeFileSync(join(dir, a), TINY_PNG);
    db.db.prepare("DELETE FROM images WHERE id = ?").run(a);
    store.unlink([a]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("dropOriginals deletes the owner's originals and marks the images shrunk", () => {
    const { db, dir, store } = setup();
    const a = store.add(TINY_PNG, { original: ORIGINAL }).id;
    const other = store.add(TINY_PNG, { original: ORIGINAL }).id;
    store.claim(joinImages("", [a]), card);
    store.claim(joinImages("", [other]), { kind: "card", id: "card-2" });
    store.dropOriginals(card);
    expect(existsSync(join(dir, `${a}.original.jpg`))).toBe(false);
    expect(existsSync(join(dir, `${a}.png`))).toBe(true);
    expect(db.getImage(a)).toMatchObject({ original: null, shrunk: true });
    expect(store.readPath(a)).toMatchObject({ path: join(dir, `${a}.png`), shrunk: true });
    expect(existsSync(join(dir, `${other}.original.jpg`))).toBe(true);
  });

  it("the startup sweep renames legacy files, still reads one whose rename failed, and deletes every orphan shape", () => {
    const { db, dir, store } = setup();
    const legacy = store.add(TINY_PNG).id;
    renameSync(join(dir, `${legacy}.png`), join(dir, legacy));
    const kept = store.add(TINY_PNG, { original: ORIGINAL }).id;
    const dropped = store.add(TINY_PNG, { original: ORIGINAL }).id;
    // Ship dropped this one's original, but the unlink failed.
    db.db.prepare("UPDATE images SET original_type = NULL, original_bytes = NULL, shrunk = 1 WHERE id = ?").run(dropped);
    const orphans = ["9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f", "8f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f.webp",
      "7f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f.original.gif"];
    for (const name of orphans) writeFileSync(join(dir, name), TINY_PNG);

    store.sweep(true);
    expect(readdirSync(dir).sort()).toEqual(
      [`${legacy}.png`, `${kept}.png`, `${kept}.original.jpg`, `${dropped}.png`].sort(),
    );
    expect(store.readPath(legacy)).toMatchObject({ path: join(dir, `${legacy}.png`) });

    // A rename that fails leaves the legacy file readable, and the next start tries again.
    const stuck = store.add(TINY_PNG).id;
    renameSync(join(dir, `${stuck}.png`), join(dir, stuck));
    if (process.getuid?.() !== 0) {
      chmodSync(dir, 0o555);
      try {
        store.sweep(true);
      } finally {
        chmodSync(dir, 0o755);
      }
      expect(existsSync(join(dir, stuck))).toBe(true);
      expect(store.read(stuck)).toEqual({ mediaType: "image/png", bytes: TINY_PNG });
      expect(store.readPath(stuck)).toBeNull();
    }
    store.sweep(true);
    expect(existsSync(join(dir, `${stuck}.png`))).toBe(true);
    rmSync(dir, { recursive: true });
  });
});

describe("attached files", () => {
  const files = (dir: string) => join(dirname(dir), "files");

  it("stores a file under its sanitized name, pending, and reads it back as a file only", () => {
    const { db, dir, store } = setup();
    const added = store.addFile("../../etc/report.pdf", tinyPdf(2));
    expect(added.name).toBe("report.pdf");
    const path = join(files(dir), added.id, "report.pdf");
    expect(readFileSync(path)).toEqual(tinyPdf(2));
    expect(db.getImage(added.id)).toMatchObject({ owner: null, mediaType: "application/pdf", name: "report.pdf", inline: true });
    expect(store.readFile(added.id)).toEqual({
      name: "report.pdf", mediaType: "application/pdf", bytes: tinyPdf(2).length, path, inline: true,
    });
    expect(store.read(added.id)).toBeNull();
    const image = store.add(TINY_PNG);
    expect(store.readFile(image.id)).toBeNull();
  });

  it("sanitizes names: path, leading dots, control characters, length in bytes, empty", () => {
    expect(safeFileName("..\\x\\..\\x.txt")).toBe("x.txt");
    expect(safeFileName(".hidden")).toBe("hidden");
    expect(safeFileName("a\u0000b\nc.log")).toBe("abc.log");
    expect(safeFileName("")).toBe("file");
    expect(safeFileName("../..")).toBe("file");
    const long = `${"ø".repeat(150)}.csv`; // 300 bytes before the extension
    const cut = safeFileName(long);
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(200);
    expect(cut.endsWith(".csv")).toBe(true);
    expect(cut.startsWith("øø")).toBe(true);
  });

  it("sniffs the type from the bytes", () => {
    expect(sniffFile(tinyPdf())).toBe("application/pdf");
    expect(sniffFile(Buffer.from("hello ünïcode\n"))).toBe("text/plain");
    expect(sniffFile(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toBe("application/octet-stream");
    expect(sniffFile(Buffer.from([0xc3, 0x28]))).toBe("application/octet-stream");
    expect(sniffFile(Buffer.alloc(0))).toBe("text/plain");
  });

  it("refuses a file over 30 MB with 413 and stores nothing", () => {
    const { db, store } = setup();
    const r = refusal(() => store.addFile("big.zip", Buffer.alloc(31_457_281)));
    expect(r).toEqual({ status: 413, message: "big.zip is over 30 MB. Attach a smaller one." });
    expect(db.imageIds().size).toBe(0);
  });

  it("checks a PDF once: plain inline; encrypted, over 100 pages or truncated not", () => {
    expect(pdfInlineCheck(tinyPdf(2))).toBe(true);
    expect(pdfInlineCheck(tinyPdf(2, { encrypted: true }))).toBe(false);
    expect(pdfInlineCheck(tinyPdf(101))).toBe(false);
    expect(pdfInlineCheck(tinyPdf(100))).toBe(true);
    expect(pdfInlineCheck(tinyPdf(2, { truncated: true }))).toBe(false);
    const { db, store } = setup();
    const enc = store.addFile("e.pdf", tinyPdf(2, { encrypted: true }));
    expect(db.getImage(enc.id)!.inline).toBe(false);
    const log = store.addFile("a.log", Buffer.from("x"));
    expect(db.getImage(log.id)!.inline).toBeNull();
  });

  it("claims and clones a text with an image and a file, copying the file's folder", () => {
    const { db, dir, store } = setup();
    const image = store.add(TINY_PNG);
    const file = store.addFile("data.csv", Buffer.from("a,b\n1,2\n"));
    const text = joinImages("Both", [image.id], [file]);
    store.claim(text, { kind: "chat", id: "chat-1" });
    expect(db.getImage(file.id)!.owner).toEqual({ kind: "chat", id: "chat-1" });
    const copy = store.cloneInto(text, { kind: "card", id: "card-1" });
    const { ids, files: copied } = splitImages(copy);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(image.id);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ bytes: file.bytes, name: "data.csv" });
    expect(copied[0]!.id).not.toBe(file.id);
    expect(readFileSync(join(files(dir), copied[0]!.id, "data.csv"), "utf8")).toBe("a,b\n1,2\n");
    expect(db.getImage(copied[0]!.id)).toMatchObject({ owner: { kind: "card", id: "card-1" }, name: "data.csv" });
  });

  it("refuses to claim a file marker whose file another owner has", () => {
    const { store } = setup();
    const file = store.addFile("a.txt", Buffer.from("x"));
    store.claim(fileMarker(file), { kind: "chat", id: "c1" });
    expect(refusal(() => store.claim(fileMarker(file), { kind: "chat", id: "c2" }))).toEqual({ status: 400, message: GONE });
  });

  it("removes files/<id>/ when the owner goes, and the sweep takes pending files and orphan folders", () => {
    let now = Date.now();
    const { db, dir, store } = setup(() => now);
    const owned = store.addFile("a.txt", Buffer.from("x"));
    store.claim(fileMarker(owned), { kind: "chat", id: "c1" });
    store.unlink(db.deleteImagesOf("chat", "c1"));
    expect(existsSync(join(files(dir), owned.id))).toBe(false);

    const pending = store.addFile("p.txt", Buffer.from("x"));
    const orphan = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
    mkdirSync(join(files(dir), orphan));
    writeFileSync(join(files(dir), orphan, "o.txt"), "x");
    now += PENDING_MS + 60_000;
    store.sweep(true);
    expect(existsSync(join(files(dir), pending.id))).toBe(false);
    expect(existsSync(join(files(dir), orphan))).toBe(false);
  });
});
