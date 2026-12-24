import assert from "node:assert/strict";
import test from "node:test";
import { toWebVtt } from "../app/shelf/subtitles.ts";
import { mergeShelfCatalog } from "../app/shelf/catalog.ts";

test("subtitle imports preserve SRT timing, multilingual text, and existing WebVTT cues", () => {
  const srt = "\uFEFF1\r\n00:00:01,025 --> 00:00:03,129\r\nHej!\r\nこんにちは";
  assert.equal(toWebVtt(srt, "film.SRT"), "WEBVTT\n\n00:00:01.025 --> 00:00:03.129\nHej!\nこんにちは\n");
  const vtt = "WEBVTT\n\n00:01.000 --> 00:02.000 line:85%\nHello\n";
  assert.equal(toWebVtt(vtt, "film.vtt"), vtt);
  assert.throws(() => toWebVtt("ordinary text", "film.vtt"), /timed cues/);
});

test("ASS and SSA imports retain dialogue, commas, line breaks and centiseconds", () => {
  const ass = [
    "[Events]", "Format: Layer, Start, End, Style, Text",
    "Dialogue: 0,0:00:05.00,0:00:06.00,Default,Second",
    "Dialogue: 0,0:00:01.25,0:00:02.40,Default,{\\i1}First, line\\NNext",
  ].join("\n");
  for (const extension of ["ass", "ssa"]) {
    assert.equal(toWebVtt(ass, `film.${extension}`),
      "WEBVTT\n\n00:00:01.250 --> 00:00:02.400\nFirst, line\nNext\n\n00:00:05.000 --> 00:00:06.000\nSecond\n");
  }
});

test("Shelf keeps the languages and caption kinds assigned in the listing", () => {
  const subtitles = [
    { src: "/api/admin/uploads/sv.vtt", language: "sv", label: "Svenska", kind: "subtitles" },
    { src: "/api/admin/uploads/en.vtt", language: "en", label: "English CC", kind: "captions" },
  ];
  const [movie] = mergeShelfCatalog([], [{ id: "film", filename: "film.mp4", title: "Film", subtitles }], {});
  assert.deepEqual(movie.subtitles, subtitles);
});
