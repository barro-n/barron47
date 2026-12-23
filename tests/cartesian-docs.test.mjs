import assert from "node:assert/strict";
import test from "node:test";
import { linkedDoc, matchesReaderSection, mergeReaderItems, normalizeContentItem, sanitizeContentIndex, STARTER_READER_ITEMS } from "../app/lib/content-index.ts";

const listing = {
  id: "docs-architecture",
  targetApp: "reader",
  kind: "document",
  title: "Architecture",
  sourceUrl: "https://docs.barron47.com/docs/architecture",
};
const sections = (item) => ["article", "pdf", "document"].filter((key) => matchesReaderSection(item, key));

test("Cartesian displays linked Docs exclusively in Documents, including legacy articles and white papers", () => {
  assert.equal(linkedDoc(listing), "architecture");
  for (const kind of ["document", "article", "pdf"]) {
    assert.deepEqual(sections({ ...listing, kind }), ["document"]);
  }
  const privacy = STARTER_READER_ITEMS.find((item) => linkedDoc(item) === "privacy");
  assert.ok(privacy);
  assert.equal(privacy.kind, "document");
  assert.deepEqual(sections(privacy), ["document"]);
  assert.deepEqual(mergeReaderItems([listing], [listing], []), [listing]);
});

test("admin saves and loaded listings normalize Docs to Documents without changing other metadata", () => {
  for (const kind of ["article", "pdf"]) {
    const legacy = { ...listing, kind, hidden: true, summary: "Custom summary", tags: ["privacy"] };
    const expected = { ...legacy, kind: "document" };
    assert.deepEqual(normalizeContentItem(legacy), expected);
    assert.deepEqual(sanitizeContentIndex([legacy]), [expected]);
    assert.deepEqual(mergeReaderItems([{ ...legacy, hidden: false }], [], []), [{ ...expected, hidden: false }]);
    assert.equal(legacy.kind, kind);
  }
  const article = { ...listing, kind: "article", sourceUrl: "https://example.org/story" };
  assert.deepEqual(sections(article), ["article"]);
  assert.equal(normalizeContentItem(article), article);
  const upload = { ...listing, kind: "pdf", fileUrl: "/uploads/doc.pdf" };
  assert.deepEqual(sections(upload), ["pdf"]);
  assert.equal(normalizeContentItem(upload), upload);
});

test("hidden, unrelated and uploaded items keep their visibility rules", () => {
  assert.deepEqual(sections({ ...listing, hidden: true }), []);
  assert.deepEqual(sections({ ...listing, targetApp: "shelf" }), []);
  assert.deepEqual(sections({ ...listing, fileUrl: "/uploads/doc.md" }), ["document"]);
  assert.deepEqual(sections({ ...listing, sourceUrl: "https://docs.barron47.com.example.org/privacy" }), ["document"]);
  assert.deepEqual(sections({ ...listing, kind: "pdf", sourceUrl: undefined }), ["pdf"]);
  assert.deepEqual(mergeReaderItems([{ ...listing, hidden: true }], [listing], []), []);
});
