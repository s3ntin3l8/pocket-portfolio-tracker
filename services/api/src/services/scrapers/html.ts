/** The few DOM reads the price scrapers need, over parse5's tree. */
import { parse, type DefaultTreeAdapterTypes } from "parse5";

export type HtmlNode = DefaultTreeAdapterTypes.Node;
export type HtmlElement = DefaultTreeAdapterTypes.Element;

export const parseHtml = (html: string): HtmlNode => parse(html);

function childrenOf(node: HtmlNode): HtmlNode[] {
  if ("content" in node) return node.content.childNodes; // <template>
  return "childNodes" in node ? node.childNodes : [];
}

export const childElements = (node: HtmlNode): HtmlElement[] =>
  childrenOf(node).filter((c): c is HtmlElement => "tagName" in c);

/** Every element below `root`, in document order. Iterative: a deeply nested page can't
 *  overflow the call stack. */
export function descendantElements(root: HtmlNode): HtmlElement[] {
  const found: HtmlElement[] = [];
  const stack = childElements(root).reverse();
  let el: HtmlElement | undefined;
  while ((el = stack.pop())) {
    found.push(el);
    for (const child of childElements(el).reverse()) stack.push(child);
  }
  return found;
}

export const attribute = (el: HtmlElement, name: string): string | undefined =>
  el.attrs.find((a) => a.name === name)?.value;

export const hasClass = (el: HtmlElement, name: string): boolean =>
  (attribute(el, "class") ?? "").split(/\s+/).includes(name);

/** The concatenated text below `node`; comments are not text. */
export function textContent(node: HtmlNode): string {
  const parts: string[] = [];
  const stack: HtmlNode[] = [node];
  let next: HtmlNode | undefined;
  while ((next = stack.pop())) {
    if (next.nodeName === "#text" && "value" in next) parts.push(next.value);
    for (const child of [...childrenOf(next)].reverse()) stack.push(child);
  }
  return parts.join("");
}
