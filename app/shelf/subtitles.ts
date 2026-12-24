export type ShelfSubtitle = {
  src: string;
  label: string;
  language: string;
  kind: "subtitles" | "captions";
};

function timestamp(value: string) {
  const match = /^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{1,3})$/.exec(value.trim());
  if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) return null;
  const [, hours = "0", minutes, seconds, fraction] = match;
  return `${hours.padStart(2, "0")}:${minutes}:${seconds}.${fraction.padEnd(3, "0")}`;
}

function cue(start: string, end: string, text: string) {
  const from = timestamp(start);
  const to = timestamp(end);
  const millis = (value: string) => {
    const [hours, minutes, seconds] = value.split(":").map(Number);
    return (hours * 3600 + minutes * 60 + seconds) * 1000;
  };
  if (!from || !to || millis(to) <= millis(from) || !text.trim()) return [];
  return [{ from, body: `${from} --> ${to}\n${text.replace(/\n[ \t]*\n+/g, "\n").trim()}` }];
}

function assCues(source: string) {
  let events = false;
  let columns: string[] = [];
  return source.split("\n").flatMap((line) => {
    const section = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (section) {
      events = section[1].toLowerCase() === "events";
      columns = [];
    }
    if (!events) return [];
    const format = /^\s*format:\s*(.*)$/i.exec(line);
    if (format) columns = format[1].split(",").map((name) => name.trim().toLowerCase());
    const dialogue = /^\s*dialogue:\s*(.*)$/i.exec(line);
    if (!dialogue || columns.at(-1) !== "text") return [];
    const fields = dialogue[1].split(",");
    if (fields.length < columns.length) return [];
    const text = fields.slice(columns.length - 1).join(",")
      .replace(/\{[^}]*\}/g, "")
      .replace(/\\[Nn]/g, "\n")
      .replace(/\\h/g, " ")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return cue(fields[columns.indexOf("start")] ?? "", fields[columns.indexOf("end")] ?? "", text);
  });
}

export function toWebVtt(source: string, filename: string): string {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const extension = filename.split(".").at(-1)?.toLowerCase();
  if (extension === "vtt") {
    if (!/^WEBVTT(?:[ \t][^\n]*)?\n/.test(text) ||
        !/^\s*(?:\d+:)?\d{2}:\d{2}\.\d{3}\s+-->\s+(?:\d+:)?\d{2}:\d{2}\.\d{3}/m.test(text)) {
      throw new Error("Expected a WebVTT file with timed cues.");
    }
    return text;
  }

  const cues = extension === "ass" || extension === "ssa"
    ? assCues(text)
    : extension === "srt" ? text.split(/\n[ \t]*\n/).flatMap((block) => {
      const lines = block.trim().split("\n");
      const index = /^\d+$/.test(lines[0]) ? 1 : 0;
      const timing = /^(\S+)\s+-->\s+(\S+)/.exec(lines[index] ?? "");
      return timing ? cue(timing[1], timing[2], lines.slice(index + 1).join("\n")) : [];
    }) : [];
  if (!cues.length) throw new Error("No timed cues found. Choose a WebVTT, SRT, ASS, or SSA subtitle file.");
  cues.sort((a, b) => Number(a.from.replace(/[:.]/g, "")) - Number(b.from.replace(/[:.]/g, "")));
  return `WEBVTT\n\n${cues.map((item) => item.body).join("\n\n")}\n`;
}
