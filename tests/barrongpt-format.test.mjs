import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsImport } from "tsx/esm/api";

const { MarkdownMessage, splitReply } = await tsImport("../app/barrongpt/MarkdownMessage.tsx", import.meta.url);
const render = (content) => renderToStaticMarkup(createElement(MarkdownMessage, { content }));

test("typing preserves multiline code and each prefix renders safely", () => {
  const source = "Example\n\n``` python\nif True:\n    print('hi')\n\t# $x$\n```\nDone";
  let partial = "";
  for (const part of splitReply(source)) {
    partial += part;
    assert.ok(source.startsWith(partial));
    render(partial);
  }
  assert.equal(partial, source);
  const html = render(partial);
  assert.match(html, /<span>python<\/span>/);
  assert.match(html, /<code>if True:\n    print.*\n\t# \$x\$<\/code>/);
  assert.doesNotMatch(html, /katex/);
  assert.match(html, /Copy code/);
});

test("fences support indentation, metadata, unclosed blocks and escaped code", () => {
  assert.match(render("  ~~~c# title\r\n  <T>\r\n  ~~~"), /<code>&lt;T&gt;<\/code>/);
  assert.match(render("```js\nconst x = 1;"), /<code>const x = 1;<\/code>/);
  assert.match(render("`$x$`"), /bgpt-inline-code">\$x\$/);
});

test("both TeX delimiter styles render inline and display math", () => {
  const html = render(String.raw`Here $x^2$ and \(\alpha\). $$
\frac{\sqrt{x}}{2}
$$ Then \[\int_0^1 x\,dx\] done.`);
  assert.equal(html.match(/class="katex"/g)?.length, 4);
  assert.equal(html.match(/class="katex-display"/g)?.length, 2);
  assert.match(html, /<mfrac>/);
  assert.match(html, /<msqrt>/);
  assert.match(html, /done\./);
});

test("currency, incomplete math, malformed TeX and HTML are safe text", () => {
  assert.doesNotMatch(render("Pay $5 or $10 today"), /katex/);
  assert.match(render("$$x+"), /\$\$x\+/);
  assert.doesNotMatch(render("$\\badcommand{<img>}$ <script>"), /<img|<script/);
});
