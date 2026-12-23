#!/bin/bash
set -euo pipefail
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
cd "$HOME/Desktop/barron47"
patch_file=$(mktemp "${TMPDIR:-/tmp}/barron47-format.XXXXXXXX")
trap 'rm -f "$patch_file"' EXIT
cat > "$patch_file" <<'BARRON47_FORMAT_PATCH'
diff --git a/app/barrongpt/BarronGptApp.tsx b/app/barrongpt/BarronGptApp.tsx
index d8ba127..f7b35e0 100644
--- a/app/barrongpt/BarronGptApp.tsx
+++ b/app/barrongpt/BarronGptApp.tsx
@@ -4,7 +4,8 @@
 
 import Link from "next/link";
 import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
-import { MarkdownMessage } from "./MarkdownMessage";
+import { MarkdownMessage, splitReply } from "./MarkdownMessage";
+import "katex/dist/katex.min.css";
 import "./barrongpt.css";
 
 type Msg = {
@@ -253,13 +254,13 @@ export default function BarronGptApp() {
       reply = "barronGPT is temporarily unavailable.";
     }
 
-    const words = reply.split(/\s+/);
+    const words = splitReply(reply);
     let idx = 0;
     if (streamTimerRef.current !== null) window.clearInterval(streamTimerRef.current);
     streamTimerRef.current = window.setInterval(() => {
       idx += 1;
       const done = idx >= words.length;
-      const partial = words.slice(0, idx).join(" ");
+      const partial = words.slice(0, idx).join("");
       setConversations((prev) =>
         prev.map((c) =>
           c.id === convId
diff --git a/app/barrongpt/MarkdownMessage.tsx b/app/barrongpt/MarkdownMessage.tsx
index 3989724..6740749 100644
--- a/app/barrongpt/MarkdownMessage.tsx
+++ b/app/barrongpt/MarkdownMessage.tsx
@@ -1,121 +1,33 @@
 "use client";
 
 import { useState, type ReactNode } from "react";
+import katex from "katex";
 
-const LATEX_SYMBOLS: Array<[RegExp, string]> = [
-  [/\\alpha\b/g, "α"],
-  [/\\beta\b/g, "β"],
-  [/\\gamma\b/g, "γ"],
-  [/\\delta\b/g, "δ"],
-  [/\\epsilon\b|\\varepsilon\b/g, "ε"],
-  [/\\zeta\b/g, "ζ"],
-  [/\\eta\b/g, "η"],
-  [/\\theta\b/g, "θ"],
-  [/\\lambda\b/g, "λ"],
-  [/\\mu\b/g, "μ"],
-  [/\\nu\b/g, "ν"],
-  [/\\xi\b/g, "ξ"],
-  [/\\pi\b/g, "π"],
-  [/\\rho\b/g, "ρ"],
-  [/\\sigma\b/g, "σ"],
-  [/\\tau\b/g, "τ"],
-  [/\\phi\b|\\varphi\b/g, "φ"],
-  [/\\chi\b/g, "χ"],
-  [/\\psi\b/g, "ψ"],
-  [/\\omega\b/g, "ω"],
-  [/\\Gamma\b/g, "Γ"],
-  [/\\Delta\b/g, "Δ"],
-  [/\\Theta\b/g, "Θ"],
-  [/\\Lambda\b/g, "Λ"],
-  [/\\Pi\b/g, "Π"],
-  [/\\Sigma\b/g, "Σ"],
-  [/\\Phi\b/g, "Φ"],
-  [/\\Psi\b/g, "Ψ"],
-  [/\\Omega\b/g, "Ω"],
-  [/\\infty\b/g, "∞"],
-  [/\\sum\b/g, "∑"],
-  [/\\prod\b/g, "∏"],
-  [/\\int\b/g, "∫"],
-  [/\\partial\b/g, "∂"],
-  [/\\nabla\b/g, "∇"],
-  [/\\pm\b/g, "±"],
-  [/\\mp\b/g, "∓"],
-  [/\\times\b/g, "×"],
-  [/\\div\b/g, "÷"],
-  [/\\cdot\b/g, "·"],
-  [/\\leq\b|\\le\b/g, "≤"],
-  [/\\geq\b|\\ge\b/g, "≥"],
-  [/\\neq\b|\\ne\b/g, "≠"],
-  [/\\approx\b/g, "≈"],
-  [/\\equiv\b/g, "≡"],
-  [/\\in\b/g, "∈"],
-  [/\\notin\b/g, "∉"],
-  [/\\subset\b/g, "⊂"],
-  [/\\subseteq\b/g, "⊆"],
-  [/\\cup\b/g, "∪"],
-  [/\\cap\b/g, "∩"],
-  [/\\forall\b/g, "∀"],
-  [/\\exists\b/g, "∃"],
-  [/\\to\b|\\rightarrow\b/g, "→"],
-  [/\\leftarrow\b/g, "←"],
-  [/\\Rightarrow\b/g, "⇒"],
-  [/\\Leftrightarrow\b/g, "⇔"],
-  [/\\ldots\b|\\dots\b/g, "…"],
-  [/\\cdots\b/g, "⋯"],
-  [/\\degree\b/g, "°"],
-  [/\\left|\\right/g, ""],
-  [/\\,|\\;|\\:|\\!/g, " "],
-  [/\\quad|\\qquad/g, "  "],
-];
-
-const SUPERSCRIPTS: Record<string, string> = {
-  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
-  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
-  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
-  n: "ⁿ", i: "ⁱ",
-};
-
-const SUBSCRIPTS: Record<string, string> = {
-  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
-  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
-  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎",
-};
-
-function toMappedScript(input: string, map: Record<string, string>, prefix: string): string {
-  const chars = Array.from(input);
-  if (chars.every((c) => map[c])) {
-    return chars.map((c) => map[c]).join("");
-  }
-  return `${prefix}(${input})`;
+// Reveal exact prefixes so line breaks, tabs and code indentation survive.
+export function splitReply(reply: string): string[] {
+  return reply.match(/\s*\S+\s*/g) ?? [reply];
 }
 
-/** Converts common LaTeX expressions into clean Unicode/typographic text. */
-function formatLatex(raw: string): string {
-  let out = raw.trim();
-  // Fractions: \frac{a}{b} -> (a)/(b)
-  for (let i = 0; i < 3; i += 1) {
-    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, a: string, b: string) => {
-      const top = a.trim();
-      const bot = b.trim();
-      return `${top.length > 1 ? `(${top})` : top}/${bot.length > 1 ? `(${bot})` : bot}`;
+function Formula({ source, display }: { source: string; display: boolean }) {
+  const className = display ? "bgpt-math-block" : "bgpt-math-inline";
+  let html: string;
+  try {
+    html = katex.renderToString(source, {
+      displayMode: display,
+      trust: false,
+      throwOnError: true,
+      maxExpand: 500,
+      maxSize: 20,
     });
+  } catch {
+    // Invalid or incomplete TeX must remain readable as escaped text.
+    return <span className={className}>{source}</span>;
   }
-  // Square roots: \sqrt{x} -> √(x)
-  out = out.replace(/\\sqrt\{([^{}]+)\}/g, (_, x: string) => `√(${x.trim()})`);
-  // \text{...} / \mathrm{...}
-  out = out.replace(/\\(?:text|mathrm|mathbf|mathit)\{([^{}]+)\}/g, "$1");
-  // Greek letters & operators
-  for (const [re, sym] of LATEX_SYMBOLS) {
-    out = out.replace(re, sym);
-  }
-  // Superscripts & subscripts
-  out = out.replace(/\^\{([^{}]+)\}/g, (_, s: string) => toMappedScript(s.trim(), SUPERSCRIPTS, "^"));
-  out = out.replace(/\^([0-9ni+-])/g, (_, s: string) => SUPERSCRIPTS[s] || `^${s}`);
-  out = out.replace(/_\{([^{}]+)\}/g, (_, s: string) => toMappedScript(s.trim(), SUBSCRIPTS, "_"));
-  out = out.replace(/_([0-9+-])/g, (_, s: string) => SUBSCRIPTS[s] || `_${s}`);
-  return out.replace(/\s{2,}/g, " ").trim();
+  return <span className={className} title={source} dangerouslySetInnerHTML={{ __html: html }} />;
 }
 
+const fence = /^(\s*)(```+|~~~+)[ \t]*([^`~\s]*)[^\n`~]*$/;
+
 function CodeBlock({ lang, code }: { lang: string; code: string }) {
   const [copied, setCopied] = useState(false);
   return (
@@ -125,8 +37,12 @@ function CodeBlock({ lang, code }: { lang: string; code: string }) {
         <button
           type="button"
           className="bgpt-code-copy"
-          onClick={() => {
-            void navigator.clipboard?.writeText(code);
+          onClick={async () => {
+            try {
+              await navigator.clipboard.writeText(code);
+            } catch {
+              return;
+            }
             setCopied(true);
             window.setTimeout(() => setCopied(false), 1500);
           }}
@@ -143,9 +59,9 @@ function CodeBlock({ lang, code }: { lang: string; code: string }) {
 
 function renderInline(text: string, keyPrefix: string): ReactNode[] {
   const nodes: ReactNode[] = [];
-  // Order matters: inline code, inline latex \(...\), inline latex $...$, bold, italic, strike, link
+  // Match code first so literal TeX in code samples stays untouched.
   const tokenRe =
-    /(`[^`\n]+`|\\\((.+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
+    /(`[^`\n]+`|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$])\$(?![\s$])[^$\n]+?(?<![\s\\])\$(?![\d$])|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
 
   let last = 0;
   let idx = 0;
@@ -164,23 +80,20 @@ function renderInline(text: string, keyPrefix: string): ReactNode[] {
           {full.slice(1, -1)}
         </code>,
       );
-    } else if (match[2] !== undefined || match[3] !== undefined) {
-      const expr = match[2] ?? match[3] ?? "";
-      nodes.push(
-        <span key={k} className="bgpt-math-inline" title={expr}>
-          {formatLatex(expr)}
-        </span>,
-      );
+    } else if (full.startsWith("$") || full.startsWith("\\")) {
+      const display = full.startsWith("$$") || full.startsWith("\\[");
+      const width = !display && full.startsWith("$") ? 1 : 2;
+      nodes.push(<Formula key={k} source={full.slice(width, -width).trim()} display={display} />);
+    } else if (match[2] !== undefined) {
+      nodes.push(<strong key={k}>{renderInline(match[2], k)}</strong>);
+    } else if (match[3] !== undefined) {
+      nodes.push(<del key={k}>{renderInline(match[3], k)}</del>);
     } else if (match[4] !== undefined) {
-      nodes.push(<strong key={k}>{renderInline(match[4], k)}</strong>);
-    } else if (match[5] !== undefined) {
-      nodes.push(<del key={k}>{renderInline(match[5], k)}</del>);
-    } else if (match[6] !== undefined) {
-      nodes.push(<em key={k}>{renderInline(match[6], k)}</em>);
-    } else if (match[7] !== undefined && match[8] !== undefined) {
+      nodes.push(<em key={k}>{renderInline(match[4], k)}</em>);
+    } else if (match[5] !== undefined && match[6] !== undefined) {
       nodes.push(
-        <a key={k} href={match[8]} target="_blank" rel="noopener noreferrer" className="bgpt-link">
-          {match[7]}
+        <a key={k} href={match[6]} target="_blank" rel="noopener noreferrer" className="bgpt-link">
+          {match[5]}
         </a>,
       );
     } else {
@@ -205,92 +118,22 @@ export function MarkdownMessage({ content }: { content: string }) {
     const line = lines[i];
 
     // Fenced code block (handles unclosed block gracefully while streaming)
-    const fenceMatch = line.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
+    const fenceMatch = line.match(fence);
     if (fenceMatch) {
-      const lang = fenceMatch[1] || "";
+      const [, indent, marker, lang] = fenceMatch;
+      const closing = new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`);
       const codeLines: string[] = [];
       i += 1;
-      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
-        codeLines.push(lines[i]);
-        i += 1;
+      while (i < lines.length && !closing.test(lines[i])) {
+        const raw = lines[i++];
+        codeLines.push(raw.startsWith(indent) ? raw.slice(indent.length) : raw);
       }
-      if (i < lines.length && /^```\s*$/.test(lines[i])) i += 1;
+      if (i < lines.length) i += 1;
       blocks.push(<CodeBlock key={`b-${keyIdx++}`} lang={lang} code={codeLines.join("\n")} />);
       continue;
     }
 
-    // Display LaTeX block: $$...$$ or \[...\]
     const trimmed = line.trim();
-    if (trimmed.startsWith("$$")) {
-      const single = trimmed.match(/^\$\$(.+)\$\$$/);
-      if (single) {
-        blocks.push(
-          <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={single[1].trim()}>
-            {formatLatex(single[1])}
-          </div>,
-        );
-        i += 1;
-        continue;
-      }
-      const mathLines: string[] = [];
-      const firstRest = trimmed.slice(2).trim();
-      if (firstRest) mathLines.push(firstRest);
-      i += 1;
-      while (i < lines.length) {
-        const cur = lines[i].trim();
-        if (cur.endsWith("$$")) {
-          const endPart = cur.slice(0, -2).trim();
-          if (endPart) mathLines.push(endPart);
-          i += 1;
-          break;
-        }
-        mathLines.push(lines[i]);
-        i += 1;
-      }
-      const expr = mathLines.join(" ").trim();
-      blocks.push(
-        <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={expr}>
-          {formatLatex(expr)}
-        </div>,
-      );
-      continue;
-    }
-
-    if (trimmed.startsWith("\\[")) {
-      const single = trimmed.match(/^\\\[(.+)\\\]$/);
-      if (single) {
-        blocks.push(
-          <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={single[1].trim()}>
-            {formatLatex(single[1])}
-          </div>,
-        );
-        i += 1;
-        continue;
-      }
-      const mathLines: string[] = [];
-      const firstRest = trimmed.slice(2).trim();
-      if (firstRest) mathLines.push(firstRest);
-      i += 1;
-      while (i < lines.length) {
-        const cur = lines[i].trim();
-        if (cur.endsWith("\\]")) {
-          const endPart = cur.slice(0, -2).trim();
-          if (endPart) mathLines.push(endPart);
-          i += 1;
-          break;
-        }
-        mathLines.push(lines[i]);
-        i += 1;
-      }
-      const expr = mathLines.join(" ").trim();
-      blocks.push(
-        <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={expr}>
-          {formatLatex(expr)}
-        </div>,
-      );
-      continue;
-    }
-
     // Blank line
     if (!trimmed) {
       i += 1;
@@ -367,12 +210,14 @@ export function MarkdownMessage({ content }: { content: string }) {
 
     // Paragraph (stop before block-level syntax)
     const paraLines: string[] = [];
+    // Always consume the first line, even for partial Markdown while typing.
+    paraLines.push(lines[i++]);
     while (
       i < lines.length &&
       lines[i].trim() !== "" &&
-      !/^```/.test(lines[i]) &&
+      !fence.test(lines[i]) &&
       !/^(#{1,3})\s+/.test(lines[i]) &&
-      !/^(\$\$|\\\[|>\s|[-*]\s+|\d+\.\s+|---+$)/.test(lines[i].trim())
+      !/^(>\s|[-*]\s+|\d+\.\s+|---+$)/.test(lines[i].trim())
     ) {
       paraLines.push(lines[i]);
       i += 1;
diff --git a/app/barrongpt/barrongpt.css b/app/barrongpt/barrongpt.css
index b13cec1..2952ccb 100644
--- a/app/barrongpt/barrongpt.css
+++ b/app/barrongpt/barrongpt.css
@@ -338,6 +338,11 @@
   line-height: 1.55;
 }
 
+.bgpt-assistant-body,
+.bgpt-md {
+  grid-template-columns: minmax(0, 1fr);
+}
+
 .bgpt-md {
   display: grid;
   gap: 8px;
@@ -448,21 +453,37 @@
 }
 
 .bgpt-math-block {
+  display: block;
+  margin: 6px 0;
   background: #19191b;
   border: 1px solid #333338;
   border-radius: 8px;
   padding: 10px 14px;
   text-align: center;
   font-family: "Times New Roman", Cambria, Georgia, serif;
-  font-style: italic;
+  font-style: normal;
   font-size: 16px;
   color: #f4f4f5;
   overflow-x: auto;
 }
 
+.bgpt-md .katex-display {
+  margin: 0;
+  text-align: center;
+}
+
+.bgpt-md .katex {
+  white-space: nowrap;
+  overflow-wrap: normal;
+}
+
 .bgpt-math-inline {
+  display: inline-block;
+  max-width: 100%;
+  overflow-x: auto;
+  vertical-align: middle;
   font-family: "Times New Roman", Cambria, Georgia, serif;
-  font-style: italic;
+  font-style: normal;
   font-size: 15px;
   color: #f4f4f5;
   padding: 0 2px;
diff --git a/tests/barrongpt-format.test.mjs b/tests/barrongpt-format.test.mjs
new file mode 100644
index 0000000..e01b858
--- /dev/null
+++ b/tests/barrongpt-format.test.mjs
@@ -0,0 +1,47 @@
+import assert from "node:assert/strict";
+import test from "node:test";
+import { createElement } from "react";
+import { renderToStaticMarkup } from "react-dom/server";
+import { tsImport } from "tsx/esm/api";
+
+const { MarkdownMessage, splitReply } = await tsImport("../app/barrongpt/MarkdownMessage.tsx", import.meta.url);
+const render = (content) => renderToStaticMarkup(createElement(MarkdownMessage, { content }));
+
+test("typing preserves multiline code and each prefix renders safely", () => {
+  const source = "Example\n\n``` python\nif True:\n    print('hi')\n\t# $x$\n```\nDone";
+  let partial = "";
+  for (const part of splitReply(source)) {
+    partial += part;
+    assert.ok(source.startsWith(partial));
+    render(partial);
+  }
+  assert.equal(partial, source);
+  const html = render(partial);
+  assert.match(html, /<span>python<\/span>/);
+  assert.match(html, /<code>if True:\n    print.*\n\t# \$x\$<\/code>/);
+  assert.doesNotMatch(html, /katex/);
+  assert.match(html, /Copy code/);
+});
+
+test("fences support indentation, metadata, unclosed blocks and escaped code", () => {
+  assert.match(render("  ~~~c# title\r\n  <T>\r\n  ~~~"), /<code>&lt;T&gt;<\/code>/);
+  assert.match(render("```js\nconst x = 1;"), /<code>const x = 1;<\/code>/);
+  assert.match(render("`$x$`"), /bgpt-inline-code">\$x\$/);
+});
+
+test("both TeX delimiter styles render inline and display math", () => {
+  const html = render(String.raw`Here $x^2$ and \(\alpha\). $$
+\frac{\sqrt{x}}{2}
+$$ Then \[\int_0^1 x\,dx\] done.`);
+  assert.equal(html.match(/class="katex"/g)?.length, 4);
+  assert.equal(html.match(/class="katex-display"/g)?.length, 2);
+  assert.match(html, /<mfrac>/);
+  assert.match(html, /<msqrt>/);
+  assert.match(html, /done\./);
+});
+
+test("currency, incomplete math, malformed TeX and HTML are safe text", () => {
+  assert.doesNotMatch(render("Pay $5 or $10 today"), /katex/);
+  assert.match(render("$$x+"), /\$\$x\+/);
+  assert.doesNotMatch(render("$\\badcommand{<img>}$ <script>"), /<img|<script/);
+});
BARRON47_FORMAT_PATCH
git apply --check "$patch_file"
npm install --save-exact --no-audit --no-fund katex@0.16.22
git apply "$patch_file"
npm run typecheck
node_modules/.bin/eslint app/barrongpt tests/barrongpt-format.test.mjs
npm test
echo "barronGPT formatting installed locally. No changes were committed or deployed."
