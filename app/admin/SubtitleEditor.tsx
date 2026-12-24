"use client";

import { toWebVtt, type ShelfSubtitle } from "@/app/shelf/subtitles";

export type SubtitleDraft = ShelfSubtitle & { id: string; file?: File };

const convertedFiles = new WeakMap<File, File>();

export async function saveSubtitles(
  drafts: SubtitleDraft[],
  upload: (file: File) => Promise<{ fileUrl: string }>,
): Promise<ShelfSubtitle[]> {
  const tracks: ShelfSubtitle[] = [];
  for (const draft of drafts) {
    const label = draft.label.trim();
    let language: string;
    try {
      language = Intl.getCanonicalLocales(draft.language.trim())[0];
      if (!language) throw new Error();
    } catch {
      throw new Error("Enter a subtitle language code such as en, sv, or pt-BR.");
    }
    if (!label) throw new Error("Enter a label for each subtitle track.");
    let src = draft.src;
    if (draft.file) {
      if (draft.file.size > 2 * 1024 * 1024) throw new Error("Subtitle files must be 2 MiB or smaller.");
      let converted = convertedFiles.get(draft.file);
      if (!converted) {
        const bytes = await draft.file.arrayBuffer();
        const prefix = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
        const encoding = prefix[0] === 0xff && prefix[1] === 0xfe ? "utf-16le"
          : prefix[0] === 0xfe && prefix[1] === 0xff ? "utf-16be" : "utf-8";
        let text: string;
        try {
          text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        } catch {
          throw new Error(`Save "${draft.file.name}" as UTF-8 text before uploading.`);
        }
        converted = new File([toWebVtt(text, draft.file.name)], `subtitle-${crypto.randomUUID()}.vtt`, { type: "text/vtt" });
        convertedFiles.set(draft.file, converted);
      }
      src = (await upload(converted)).fileUrl;
    }
    if (!src) throw new Error("Choose a file for each subtitle track.");
    tracks.push({ src, label, language, kind: draft.kind });
  }
  return tracks;
}

export default function SubtitleEditor({ drafts, onChange, disabled }: {
  drafts: SubtitleDraft[];
  onChange: (drafts: SubtitleDraft[]) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="admin-subtitle-editor" disabled={disabled}>
      <legend>Subtitle tracks</legend>
      {drafts.map((draft, index) => {
        const update = (changes: Partial<SubtitleDraft>) =>
          onChange(drafts.map((row) => row.id === draft.id ? { ...row, ...changes } : row));
        return (
          <div className="admin-form-grid" key={draft.id}>
            <label><span>Track {index + 1} label</span>
              <input required maxLength={80} value={draft.label} onChange={(e) => update({ label: e.target.value })} />
            </label>
            <label><span>Language code</span>
              <input required maxLength={35} placeholder="en, sv, pt-BR" value={draft.language} onChange={(e) => update({ language: e.target.value })} />
            </label>
            <label><span>Type</span>
              <select value={draft.kind} onChange={(e) => update({ kind: e.target.value === "captions" ? "captions" : "subtitles" })}>
                <option value="subtitles">Subtitles</option>
                <option value="captions">Closed captions</option>
              </select>
            </label>
            <label><span>{draft.src ? "Replace file (optional)" : "Subtitle file"}</span>
              <input type="file" accept=".vtt,.srt,.ass,.ssa" required={!draft.src && !draft.file}
                onChange={(e) => update({ file: e.target.files?.[0] })} />
              {draft.file && <small>{draft.file.name}</small>}
            </label>
            <div><button type="button" className="admin-btn-ghost"
              onClick={() => onChange(drafts.filter((row) => row.id !== draft.id))}>Remove track</button></div>
          </div>
        );
      })}
      <div><button type="button" className="admin-btn-ghost" onClick={() => onChange([
        ...drafts, { id: crypto.randomUUID(), src: "", label: "", language: "", kind: "subtitles" },
      ])}>Add subtitle track</button></div>
      <small>WebVTT, SRT, ASS, or SSA. ASS and SSA import as timed text.</small>
    </fieldset>
  );
}
