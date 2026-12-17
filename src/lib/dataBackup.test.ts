import assert from "node:assert/strict";
import { test } from "node:test";
import { createBackup, parseBackup } from "./dataBackup";

test("JSON backup round-trips empty local data", () => {
  const backup = createBackup({ teams: [], matches: [], activeMatchId: null }, new Date("2026-01-02T03:04:05.000Z"));
  const parsed = parseBackup(backup);

  assert.equal(parsed.format, "gully-cricket-scorer-backup");
  assert.deepEqual(parsed.data, { teams: [], matches: [], activeMatchId: null });
});

test("JSON backup rejects files that are not app backups", () => {
  assert.throws(() => parseBackup("not json"), /not valid JSON/);
  assert.throws(() => parseBackup(JSON.stringify({ teams: [], matches: [] })), /not a Gully Cricket Scorer backup/);
});

test("JSON backup clears an active match reference that cannot be resumed", () => {
  const contents = JSON.stringify({
    format: "gully-cricket-scorer-backup",
    version: 1,
    exportedAt: "2026-01-02T03:04:05.000Z",
    data: { teams: [], matches: [], activeMatchId: "missing-match" },
  });

  assert.equal(parseBackup(contents).data.activeMatchId, null);
});