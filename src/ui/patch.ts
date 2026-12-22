/**
 * Обновление разметки без пересоздания узлов.
 *
 * Панели перерисовываются каждую секунду. Если каждый раз заменять innerHTML,
 * кнопка может исчезнуть между нажатием и отпусканием мыши — клик потеряется,
 * а фокус, наведение и позиция прокрутки будут сбрасываться. Поэтому новая
 * разметка превращается в патч: узлы с тем же тегом и data-key обновляются
 * на месте, а новые и удалённые — добавляются и убираются.
 */

const lastHtml = new WeakMap<Element, string>();

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const COMMENT_NODE = 8;

/** Применяет html к контейнеру, сохраняя существующие узлы. */
export function patchHtml(container: Element, html: string): void {
  if (lastHtml.get(container) === html) return;
  lastHtml.set(container, html);
  const template = container.ownerDocument.createElement("template");
  template.innerHTML = html;
  patchChildren(container, template.content);
}

function nodeKey(node: Node): string | null {
  return node.nodeType === ELEMENT_NODE
    ? (node as Element).getAttribute("data-key")
    : null;
}

function isSameKind(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
  return nodeKey(a) === nodeKey(b);
}

function patchChildren(parent: Element, source: Node): void {
  const doc = parent.ownerDocument;
  let current: ChildNode | null = parent.firstChild;
  let next = source.firstChild;

  while (next) {
    const nextSource = next.nextSibling;
    let match: ChildNode | null = null;

    if (current && isSameKind(current, next)) {
      match = current;
    } else if (nodeKey(next) !== null) {
      // Список сдвинулся: ищем тот же ключ дальше и переносим узел на место.
      let candidate = current?.nextSibling ?? null;
      while (candidate) {
        if (isSameKind(candidate, next)) {
          match = candidate;
          break;
        }
        candidate = candidate.nextSibling;
      }
      if (match) parent.insertBefore(match, current);
    }

    if (match) {
      patchNode(match, next);
      current = match.nextSibling;
    } else {
      parent.insertBefore(doc.importNode(next, true), current);
    }
    next = nextSource;
  }

  while (current) {
    const following = current.nextSibling;
    parent.removeChild(current);
    current = following;
  }
}

function patchNode(current: Node, next: Node): void {
  if (current.nodeType === TEXT_NODE || current.nodeType === COMMENT_NODE) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  if (current.nodeType !== ELEMENT_NODE) return;

  const element = current as Element;
  const source = next as Element;

  const sourceAttributes = source.attributes;
  for (let i = 0; i < sourceAttributes.length; i += 1) {
    const { name, value } = sourceAttributes[i];
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }
  const currentAttributes = element.attributes;
  for (let i = currentAttributes.length - 1; i >= 0; i -= 1) {
    const { name } = currentAttributes[i];
    if (!source.hasAttribute(name)) element.removeAttribute(name);
  }

  patchChildren(element, source);
}
