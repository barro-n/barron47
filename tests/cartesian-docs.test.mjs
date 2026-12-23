import assert from "node:assert/strict";
import test from "node:test";
import { linkedDoc, matchesReaderSection, mergeReaderItems, STARTER_READER_ITEMS } from "../app/lib/content-index.ts";

const listing = {
  id: "docs-architecture",
  targetApp: "reader",
  kind: "document",
  title: "Architecture",
  sourceUrl: "https://docs.barron47.com/docs/architecture",
};
const sections = (item) => ["article", "pdf", "document"].filter((key) => matchesReaderSection(item, key));

test("Cartesian displays linked Docs on the front page and in Documents", () => {
  assert.equal(linkedDoc(listing), "architecture");
  assert.deepEqual(sections(listing), ["article", "document"]);
  const privacy = STARTER_READER_ITEMS.find((item) => linkedDoc(item) === "privacy");
  assert.ok(privacy);
  assert.deepEqual(sections(privacy), ["article", "pdf", "document"]);
  assert.deepEqual(mergeReaderItems([listing], [listing], []), [listing]);
});

test("hidden, unrelated and uploaded items keep their visibility rules", () => {
  assert.deepEqual(sections({ ...listing, hidden: true }), []);
  assert.deepEqual(sections({ ...listing, targetApp: "shelf" }), []);
  assert.deepEqual(sections({ ...listing, fileUrl: "/uploads/doc.md" }), ["document"]);
  assert.deepEqual(sections({ ...listing, sourceUrl: "https://docs.barron47.com.example.org/privacy" }), ["document"]);
  assert.deepEqual(sections({ ...listing, kind: "pdf", sourceUrl: undefined }), ["pdf"]);
  assert.deepEqual(mergeReaderItems([{ ...listing, hidden: true }], [listing], []), []);
});
