import assert from "node:assert/strict";
import { escapeHtml, isLocalUrl, markdownToHtml, messagesSize, normUrl, parseButtons, refusal, splitParts, stripHandlers } from "../src/lib.js";

for (const u of [
  "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/",
  "http://localhost/", "http://localhost./", "http://foo.localhost/", "http://192.168.1.5/", "http://172.20.0.1/",
  "http://10.0.0.1/", "http://100.64.1.1/", "http://169.254.169.254/latest/meta-data", "http://printer.local/",
  "http://metadata.google.internal/", "http://127.0.0.1.nip.io/", "http://0/", "http://[fd00::1]/", "http://[fe80::1]/",
  "http://myhost/", "http://198.18.0.1/", "http://198.19.255.1/", "http://192.0.0.1/",
  "http://224.0.0.1/", "http://255.255.255.255/", "http://240.0.0.1/", "http://198.18.128.1/", "http://192.0.0.255/",
  "http://[::7f00:1]/", "http://[::ffff:7f00:1]/", "http://[64:ff9b::7f00:1]/", "http://[2002:7f00:1::]/", "http://[fec0::1]/", "http://[ff02::1]/", "http://[0:0:bbe0::20f]/",
]) assert.ok(isLocalUrl(u), `${u} should be local`);

for (const u of ["http://example.com/", "https://news.example.org/a?b=1", "http://8.8.8.8/", "http://198.20.0.1/", "http://198.17.255.255/", "http://223.255.255.1/", "http://[2606:4700::1111]/", "http://[fe8::1]/", "http://[fc0::1]/", "http://192.0.1.1/", "https://sub.nip.io.example.com/"]) {
  assert.equal(refusal(u), null, `${u} should be allowed`);
}
assert.match(refusal("https://example.com:8443/"), /port/);
console.log("address guard OK");

assert.equal(normUrl("https://Example.com/a/#frag"), "https://example.com/a");
assert.equal(normUrl("not a url"), null);
console.log("normUrl OK");

assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
const md = markdownToHtml("# Title\n- one\n- two\n\n**bold** *it* `code <b>` <script>alert(1)</script>\n[x](https://evil.example)\n```\nfenced <i>\n```");
assert.ok(!md.includes("<script"), "raw tags are escaped");
assert.ok(!md.includes("<a "), "model-written links stay text");
assert.ok(md.includes("<li>one") && md.includes("<b>bold</b>") && md.includes("<i>it</i>") && md.includes("<code>code &lt;b&gt;</code>"));
assert.ok(md.includes("<pre><code>fenced &lt;i&gt;\n</code></pre>"));
for (const forged of ["<0>", "\0" + "0" + "\0"]) assert.ok(!markdownToHtml(forged).includes("undefined"), "placeholders cannot be forged");
console.log("markdown OK");

const { buttons, bad } = parseButtons("Day | 1d | Summarize {period}\nMentions | 7d mentions | Which need me?\nUnread | unread | What did I miss?\nbroken | 3x | prompt\nno prompt | 1d\n\n");
assert.deepEqual(buttons.map((b) => [b.label, b.days, b.unread, b.mentions]), [["Day", 1, false, false], ["Mentions", 7, false, true], ["Unread", 0, true, false]]);
assert.deepEqual(bad, ["broken", "no prompt"]);
assert.equal(parseButtons("A | | a | b").buttons[0].prompt, "a|b");
console.log("buttons OK");

const day = 86400000;
const t0 = new Date(2026, 9, 5, 9).getTime();
const msgs = Array.from({ length: 60 }, (_, i) => ({ id: `$${i}`, ts: t0 + Math.floor(i / 6) * day + (i % 6) * 60000, sender: "Ana", body: "x".repeat(40) }));
assert.equal(splitParts(msgs, messagesSize(msgs)).length, 1);
const parts = splitParts(msgs, 2000);
assert.ok(parts.length > 1);
assert.deepEqual(parts.flat().map((m) => m.id), msgs.map((m) => m.id), "no message lost or reordered");
for (const p of parts) assert.ok(messagesSize(p) <= 2000 || p.length === 1);
const again = splitParts(msgs.slice(0, 40), 2000);
assert.deepEqual(again[0].map((m) => m.id), parts[0].map((m) => m.id), "older parts stay the same when newer messages are added");
console.log("splitParts OK");
assert.equal(stripHandlers("<p>set one = 5 and onion = 7</p>"), "<p>set one = 5 and onion = 7</p>");
assert.equal(stripHandlers('<a href="/x" onclick="go()" class=a>k</a>'), '<a href="/x" class=a>k</a>');
assert.equal(stripHandlers("<img src=x onerror=alert(1)>text onload = y"), "<img src=x>text onload = y");
assert.equal(stripHandlers('<a title="x>y" onclick="go()">t</a>'), '<a title="x>y">t</a>');
assert.equal(stripHandlers('<a title="a onclick=b" href=u>t</a>'), '<a title="a onclick=b" href=u>t</a>');
assert.equal(stripHandlers("<img/onerror=alert(1)>"), "<img>");
assert.equal(stripHandlers('<a href="x"onclick="go()">t</a>'), '<a href="x">t</a>');
assert.equal(stripHandlers("<one onx=1>a < set one = 5 > c</one>"), "<one>a < set one = 5 > c</one>");
assert.equal(stripHandlers('<script onload="x"src="y">1</script>'), '<script src="y">1</script>');
assert.equal(stripHandlers('<a onclick=f("x") href=y>t</a>'), "<a href=y>t</a>");
assert.equal(stripHandlers("<a href=x' onclick=y>t</a>"), "<a href=x'>t</a>");
assert.equal(stripHandlers("<a title=it's>set once = 5, don't</a>"), "<a title=it's>set once = 5, don't</a>");
assert.equal(stripHandlers('<a title="x onclick=y'), '<a title="x onclick=y');
for (const s of ["<a " + "on".repeat(1e5) + ">", "<a onclick=x" + " ".repeat(1e5) + ">", '<a"b" '.repeat(2e4) + "'", "<a" + "x".repeat(1e5) + "'"]) {
  const t = performance.now();
  stripHandlers(s);
  assert.ok(performance.now() - t < 500, "stripHandlers stays linear");
}
console.log("stripHandlers OK");
console.log("ALL OK");
