export function jsonLines(pretty: string) {
  const stack: number[] = [];
  const lines = pretty.split("\n").map(line => ({
    text: line.trimStart(), depth: 0, end: -1,
  }));
  for (const [i, line] of lines.entries()) {
    if (/^[}\]]/.test(line.text)) {
      const start = stack.pop();
      if (start !== undefined) lines[start].end = i;
    }
    line.depth = stack.length;
    if (/[\[{]$/.test(line.text)) stack.push(i);
  }
  return lines;
}

// XML 只解析为独立文档，禁止 DTD；混合文本和 xml:space 保留原有空白。
export function prettyXml(text: string): string | null {
  if (!/^\s*</.test(text) || /<!DOCTYPE/i.test(text)) return null;
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return null;
  function indent(el: Element, depth: number) {
    if (depth > 80 || !el.childElementCount || el.getAttribute("xml:space") === "preserve") return;
    const nodes = [...el.childNodes];
    if (nodes.some(n => n.nodeType === Node.CDATA_SECTION_NODE ||
      (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))) return;
    const prefix = "\n" + "  ".repeat(depth);
    for (const child of nodes) {
      if (child.nodeType === Node.TEXT_NODE) child.remove();
      else {
        el.insertBefore(doc.createTextNode(prefix + "  "), child);
        if (child.nodeType === Node.ELEMENT_NODE) indent(child as Element, depth + 1);
      }
    }
    el.appendChild(doc.createTextNode(prefix));
  }
  indent(doc.documentElement, 0);
  const declaration = text.match(/^\s*(<\?xml\s[^?]*\?>)/)?.[1];
  return (declaration ? declaration + "\n" : "") + new XMLSerializer().serializeToString(doc);
}
