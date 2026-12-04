// Functions of the panel that touch neither the DOM nor extension APIs, so Node tests can import them.

export function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function formatTime(ts) {
  return new Date(ts).toLocaleString("sv-SE").slice(0, 16);
}

export function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = "";
    return x.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

function inlineMarkdown(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, "$1<i>$2</i>");
}

// Escaped first, so only the tags added here exist. Links the model writes stay
// plain text: a click on one would send whatever the model put in the URL.
export function markdownToHtml(text) {
  const blocks = [];
  // escaped text has no "<", so a <N> placeholder cannot be forged
  const src = escapeHtml(text).replace(/```(?:\w*)\n?([\s\S]*?)```/g, (_, code) => `<${blocks.push(code) - 1}>`);
  const out = [];
  let para = [];
  const lists = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.join("<br>")}</p>`);
    para = [];
  };
  const closeLists = (indent = -1) => {
    while (lists.length && lists.at(-1).indent > indent) out.push(`</li></${lists.pop().tag}>`);
  };
  for (const line of src.split("\n")) {
    const item = line.match(/^(\s*)(?:[*+-]|(\d+)[.)])\s+(.*)$/);
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line) || /^\s*<\d+>\s*$/.test(line) || /^#{1,6}\s/.test(line)) {
      flush();
      closeLists();
      if (line.includes("<")) out.push(line.trim());
      else if (line.startsWith("#")) out.push(`<div class="h">${inlineMarkdown(line.replace(/^#+\s+/, ""))}</div>`);
      else out.push("<hr>");
    } else if (item) {
      flush();
      const indent = item[1].replace(/\t/g, "    ").length;
      const tag = item[2] ? "ol" : "ul";
      closeLists(indent);
      const top = lists.at(-1);
      if (top?.indent === indent && top.tag === tag) {
        out.push("</li>");
      } else {
        if (top?.indent === indent) out.push(`</li></${lists.pop().tag}>`);
        out.push(tag === "ol" ? `<ol start="${item[2]}">` : "<ul>");
        lists.push({ tag, indent });
      }
      out.push(`<li>${inlineMarkdown(item[3])}`);
    } else if (!line.trim()) {
      flush();
    } else if (lists.length && /^\s/.test(line)) {
      out.push(`<br>${inlineMarkdown(line.trim())}`);
    } else {
      closeLists();
      para.push(inlineMarkdown(line));
    }
  }
  flush();
  closeLists();
  return out.join("").replace(/<(\d+)>/g, (_, i) => `<pre><code>${blocks[i]}</code></pre>`);
}

function replyMarker(m) {
  if (!m.replyTo) return "";
  const who = m.replyToSender;
  const target = m.replyRef ? `[#${m.replyRef}]${who ? ` ${who}` : ""}` : who ? `an earlier message by ${who}` : "an earlier message";
  return ` (replying to ${target})`;
}

export function formatMsg(m) {
  return `${m.ref ? `[#${m.ref}] ` : ""}[${formatTime(m.ts)}] ${m.sender}${replyMarker(m)}: ${m.body}`;
}

function weekStart(m) {
  const d = new Date(m.ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

function runsBy(messages, key) {
  const runs = [];
  let last;
  for (const m of messages) {
    const k = key(m);
    if (!runs.length || k !== last) runs.push([]);
    runs.at(-1).push(m);
    last = k;
  }
  return runs;
}

export function messagesSize(messages) {
  return messages.reduce((n, m) => n + formatMsg(m).length, 0);
}

// Calendar weeks, then days, then runs that fit: older parts keep the same
// messages from one run to the next, so their summaries can be cached.
export function splitParts(messages, budget) {
  const lens = new Map(messages.map((m) => [m, formatMsg(m).length]));
  const size = (ms) => ms.reduce((n, m) => n + lens.get(m), 0);
  const keys = [weekStart, (m) => formatTime(m.ts).slice(0, 10)];
  const split = (ms, level) => {
    if (size(ms) <= budget) return [ms];
    if (level < keys.length) return runsBy(ms, keys[level]).flatMap((run) => split(run, level + 1));
    const out = [[]];
    let used = 0;
    for (const m of ms) {
      const len = lens.get(m);
      if (used + len > budget && out.at(-1).length) {
        out.push([]);
        used = 0;
      }
      out.at(-1).push(m);
      used += len;
    }
    return out;
  };
  return split(messages, 0);
}

const V4_LOCAL = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/3",
];
const v4 = (a) => a.split(".").reduce((n, o) => n * 256 + Number(o), 0);
const inCidr = (n, cidr) => {
  const [a, bits] = cidr.split("/");
  return (n ^ v4(a)) >>> (32 - bits) === 0;
};

// This computer and private networks, by address, local-only name, or one of the
// public domains that resolve to the address their name spells out
// (127.0.0.1.nip.io). Any other public name that resolves to a private address
// is not caught. URL has already written IPv4 as dotted decimal and IPv6 as
// compressed lowercase hex.
export function isLocalUrl(url) {
  const h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (h.includes(":")) {
    // the first two 16-bit groups; after "::" every group is zero
    const [g0 = 0, g1 = 0] = h.split("::")[0].split(":").map((x) => parseInt(x || "0", 16));
    // fc00::/6 (unique local, link/site-local, multicast), ::/32 (loopback, IPv4-compatible
    // and -mapped), 64:ff9b::/32 (NAT64), 2002::/16 (6to4)
    return g0 >= 0xfc00 || (g0 === 0 && g1 === 0) || (g0 === 0x64 && g1 === 0xff9b) || g0 === 0x2002;
  }
  if (/^[\d.]+$/.test(h)) return V4_LOCAL.some((c) => inCidr(v4(h), c));
  return (
    !h.includes(".") ||
    /\.(?:localhost|local|lan|internal|home\.arpa)$/.test(h) ||
    /(?:^|\.)(?:nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|vcap\.me|traefik\.me)$/.test(h)
  );
}

// Why fetch_url must not open a URL, or null. Services on this computer and
// network usually listen on a port of their own; public sites use the default.
export function refusal(url) {
  if (new URL(url).port) return "it names a port, as services on this computer or network usually do";
  return isLocalUrl(url) ? "it points to this computer or a local network" : null;
}

// One button per line: label | period | prompt. Period words: Nd (days),
// unread (since the read marker), mentions (only messages addressed to the user).
export function parseButtons(text) {
  const buttons = [];
  const bad = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [label, period = "", ...rest] = line.split("|").map((s) => s.trim());
    const prompt = rest.join("|");
    const words = period.toLowerCase().split(/\s+/).filter(Boolean);
    if (!label || !prompt || words.some((w) => !/^(?:\d+d|unread|mentions)$/.test(w))) {
      bad.push(label || line.trim());
      continue;
    }
    const days = Number(words.find((w) => /^\d+d$/.test(w))?.slice(0, -1) ?? 0);
    buttons.push({ label, prompt, days, unread: words.includes("unread"), mentions: words.includes("mentions") });
  }
  return { buttons, bad };
}

// Inline on* handlers in fetched pages trip the extension CSP even in an inert
// DOMParser document, so drop them. Only inside tags: page text such as
// "set one = 5" must survive. One linear forward pass using the tokenizer's
// rules: quotes delimit only right after "=", unquoted values end at space or ">".
export function stripHandlers(html) {
  const tag = /<[a-z][^\s/>]*/gi;
  const attr = /([\s/]*)([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"[^"]*"?|'[^']*'?|[^\s>]*))?/y;
  let out = "";
  let last = 0;
  // an attribute run ends only at spaces or slashes before ">" or the end, so the
  // tag's tail is copied with the text that follows it
  while (tag.exec(html)) {
    out += html.slice(last, tag.lastIndex);
    let gap = false;
    attr.lastIndex = last = tag.lastIndex;
    for (let a; (a = attr.exec(html)); ) {
      last = attr.lastIndex;
      if (/^on[a-z]+$/i.test(a[2])) gap = true;
      else {
        out += gap && !a[1] ? ` ${a[0]}` : a[0];
        gap = false;
      }
    }
    tag.lastIndex = last;
  }
  return out + html.slice(last);
}
