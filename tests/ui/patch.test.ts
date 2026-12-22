// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { patchHtml } from "../../src/ui/patch";

let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root")!;
});

describe("patchHtml", () => {
  it("создаёт разметку при первом вызове", () => {
    patchHtml(root, '<button data-key="a" class="x">A</button>');
    expect(root.innerHTML).toBe('<button data-key="a" class="x">A</button>');
  });

  it("не трогает DOM, если разметка не изменилась", () => {
    const html = '<button data-key="a">A</button><span>1</span>';
    patchHtml(root, html);
    const button = root.querySelector("button");
    const span = root.querySelector("span");
    patchHtml(root, html);
    expect(root.querySelector("button")).toBe(button);
    expect(root.querySelector("span")).toBe(span);
  });

  it("обновляет текст и атрибуты на месте, сохраняя узел", () => {
    patchHtml(root, '<button data-key="a" class="x" title="one">A</button>');
    const button = root.querySelector("button")!;
    const label = button.firstChild!;

    patchHtml(root, '<button data-key="a" class="y" title="two">B</button>');

    expect(root.querySelector("button")).toBe(button);
    expect(button.firstChild).toBe(label);
    expect(button.textContent).toBe("B");
    expect(button.className).toBe("y");
    expect(button.getAttribute("title")).toBe("two");
  });

  it("удаляет атрибуты, которых больше нет", () => {
    patchHtml(root, '<button data-key="a" disabled title="t">A</button>');
    const button = root.querySelector("button")!;
    patchHtml(root, '<button data-key="a">A</button>');
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.hasAttribute("title")).toBe(false);
    expect(root.querySelector("button")).toBe(button);
  });

  it("переносит узел с тем же ключом при сдвиге списка", () => {
    patchHtml(
      root,
      '<div data-key="1">one</div><div data-key="2">two</div><div data-key="3">three</div>'
    );
    const [first, second, third] = Array.from(root.querySelectorAll("div"));

    patchHtml(root, '<div data-key="3">three</div><div data-key="1">one</div>');

    const items = Array.from(root.querySelectorAll("div"));
    expect(items).toHaveLength(2);
    expect(items[0]).toBe(third);
    expect(items[1]).toBe(first);
    expect(second.isConnected).toBe(false);
    expect(items[0].textContent).toBe("three");
  });

  it("добавляет новые и убирает лишние узлы", () => {
    patchHtml(root, "<p>one</p><p>two</p>");
    const first = root.querySelector("p")!;
    patchHtml(root, "<p>one</p><p>three</p><p>four</p>");
    expect(root.querySelectorAll("p")).toHaveLength(3);
    expect(root.querySelector("p")).toBe(first);
    expect(root.textContent).toBe("onethreefour");
    patchHtml(root, "");
    expect(root.childNodes).toHaveLength(0);
  });

  it("заменяет узел другого тега или с чужим ключом", () => {
    patchHtml(root, '<div data-key="a">A</div>');
    const div = root.querySelector("div")!;
    patchHtml(root, '<span data-key="a">A</span>');
    expect(root.querySelector("div")).toBeNull();
    expect(root.querySelector("span")).not.toBe(div);

    patchHtml(root, '<span data-key="b">B</span>');
    const span = root.querySelector("span")!;
    patchHtml(root, '<span data-key="c">C</span>');
    expect(root.querySelector("span")).not.toBe(span);
    expect(root.textContent).toBe("C");
  });

  it("обновляет вложенные структуры и текстовые узлы", () => {
    patchHtml(root, "<ul><li><b>1</b> one</li><!-- note --><li><b>2</b> two</li></ul>");
    const list = root.querySelector("ul")!;
    const firstItem = list.querySelector("li")!;
    const bold = firstItem.querySelector("b")!;

    patchHtml(root, "<ul><li><b>1</b> uno</li><!-- changed --><li><b>2</b> two</li></ul>");

    expect(root.querySelector("ul")).toBe(list);
    expect(list.querySelector("li")).toBe(firstItem);
    expect(firstItem.querySelector("b")).toBe(bold);
    expect(firstItem.textContent).toBe("1 uno");
    expect(list.childNodes[1].nodeValue).toBe(" changed ");
  });

  it("не стирает введённый пользователем текст", () => {
    patchHtml(root, '<input data-key="name" value="Нора" />');
    const input = root.querySelector("input")!;
    input.value = "Нора Разум";

    patchHtml(root, '<input data-key="name" value="Нора" />');
    expect(root.querySelector("input")).toBe(input);
    expect(input.value).toBe("Нора Разум");

    // Новое значение из состояния подставляется, если пользователь не печатал.
    const fresh = document.createElement("div");
    document.body.appendChild(fresh);
    patchHtml(fresh, '<input data-key="name" value="Нора" />');
    patchHtml(fresh, '<input data-key="name" value="Ада" />');
    expect(fresh.querySelector("input")!.value).toBe("Ада");
  });

  it("корректно переключается между разными шаблонами", () => {
    const a = '<div data-key="a" class="panel">A</div>';
    const b = '<section data-key="b"><p>B</p></section>';
    patchHtml(root, a);
    const first = root.firstElementChild!;
    patchHtml(root, b);
    expect(root.innerHTML).toBe(b);
    patchHtml(root, a);
    expect(root.innerHTML).toBe(a);
    // Узел вернулся новым: его прежний экземпляр относился к другому шаблону.
    expect(root.firstElementChild).not.toBe(first);
  });
});
