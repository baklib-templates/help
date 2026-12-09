import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { Application } from "@hotwired/stimulus";
import { renderMarkdown } from "../safe_markdown.js";
import TocController, { buildToc } from "../controllers/toc_controller.js";
import HelpAiPromptController from "../controllers/help_ai_prompt_controller.js";
import HelpUiController from "../controllers/help_ui_controller.js";
import ImagesViewerController from "../controllers/images_viewer_controller.js";

async function withControllers(html, controllers, run) {
  const dom = new JSDOM(html, { url: "https://help.example.test/", pretendToBeVisual: true });
  const names = ["window", "document", "MutationObserver", "Node", "Element", "HTMLElement", "Event", "CustomEvent", "KeyboardEvent", "MouseEvent", "localStorage", "requestAnimationFrame", "cancelAnimationFrame"];
  const previous = new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: name === "window" ? dom.window : dom.window[name] });
  const application = Application.start();
  for (const [name, controller] of Object.entries(controllers)) application.register(name, controller);
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  try {
    await tick();
    await run({ dom, document: dom.window.document, tick });
  } finally {
    dom.window.document.querySelectorAll("[data-controller]").forEach((element) => element.removeAttribute("data-controller"));
    await tick();
    application.stop();
    dom.window.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

test("AI answers retain readable Markdown and safe references without executable HTML", () => {
  const { document } = new JSDOM("", { url: "https://help.example.test/" }).window;
  const output = document.createElement("div");
  output.append(renderMarkdown("## Answer\n\n- **Useful** guidance\n\n[Source](https://docs.example.test/a)\n\n[Unsafe](javascript:alert(1))\n\n<script>alert(1)</script><img src=x onerror=alert(1)><svg onload=alert(1)></svg><a href='data:text/html,hello' onclick='alert(1)'>Bad</a>", document));
  assert.equal(output.querySelector("h2").textContent, "Answer");
  assert.equal(output.querySelector("li strong").textContent, "Useful");
  const source = output.querySelector('a[href="https://docs.example.test/a"]');
  assert.equal(source.rel, "noopener noreferrer");
  assert.equal(source.target, "_blank");
  assert.equal(output.querySelectorAll("script,img,svg,[onclick],[onerror],[onload]").length, 0);
  assert.equal(output.querySelectorAll("a[href]").length, 1);
  assert.ok(output.textContent.includes("Unsafe"));
});

test("TOC supports non-Latin and repeated headings while preserving existing anchors", () => {
  const { document } = new JSDOM('<div id="入门"></div><article><h2>入门</h2><h3>入门</h3><h2 id="existing">Existing section</h2><h3 id="existing">Repeated source anchor</h3><h2></h2></article><ol></ol>').window;
  const content = document.querySelector("article");
  const list = document.querySelector("ol");
  const headings = buildToc(content, list);
  assert.deepEqual(headings.map((heading) => heading.id), ["入门-2", "入门-3", "existing", "existing-2"]);
  assert.equal(list.children.length, 4);
  assert.equal(list.querySelectorAll('[data-level="3"]').length, 2);
  const anchors = [...list.querySelectorAll("a")].map((link) => link.getAttribute("href"));
  buildToc(content, list);
  assert.deepEqual([...list.querySelectorAll("a")].map((link) => link.getAttribute("href")), anchors);
});

test("desktop and mobile TOCs both render and follow the same article position", async () => {
  await withControllers('<section data-controller="toc"><article data-toc-target="content"><h2>First section</h2><h3>Next section</h3></article><details data-toc-target="panel" hidden><summary>On this page</summary><ol data-toc-target="list"></ol></details><aside data-toc-target="panel" hidden><ol data-toc-target="list"></ol></aside></section>', { toc: TocController }, async ({ dom, document }) => {
    const lists = [...document.querySelectorAll('[data-toc-target="list"]')];
    const panels = [...document.querySelectorAll('[data-toc-target="panel"]')];
    const headings = [...document.querySelectorAll("h2,h3")];
    assert.deepEqual(lists.map((list) => list.children.length), [2, 2]);
    assert.deepEqual(panels.map((panel) => panel.hidden), [false, false]);
    assert.deepEqual([...lists[0].querySelectorAll("a")].map((link) => link.hash), [...lists[1].querySelectorAll("a")].map((link) => link.hash));
    let secondTop = 700;
    headings[0].getBoundingClientRect = () => ({ top: -100 });
    headings[1].getBoundingClientRect = () => ({ top: secondTop });
    const scroll = async () => {
      dom.window.dispatchEvent(new dom.window.Event("scroll"));
      await new Promise((resolve) => dom.window.requestAnimationFrame(resolve));
    };
    await scroll();
    assert.deepEqual(lists.map((list) => list.querySelector('[aria-current="location"]').textContent), ["First section", "First section"]);
    secondTop = 100;
    await scroll();
    assert.deepEqual(lists.map((list) => list.querySelector('[aria-current="location"]').textContent), ["Next section", "Next section"]);
    assert.deepEqual(lists.map((list) => list.querySelectorAll('[aria-current="location"]').length), [1, 1]);
  });
});

test("AI search stays in the aside until the visitor asks", async () => {
  const html = `<aside data-controller="help-ai-prompt"><button type="button" id="ask" data-help-ai-prompt-target="ask" data-action="click->help-ai-prompt#open">询问 AI</button><section id="panel" data-help-ai-prompt-target="panel" hidden><div id="thread" data-help-ai-prompt-target="thread" hidden></div><p id="empty" data-help-ai-prompt-target="empty" hidden>请输入你的问题。</p><textarea data-help-ai-prompt-target="input" data-action="keydown->help-ai-prompt#submit:capture"></textarea><button type="button" id="send" data-action="click->help-ai-prompt#submit:capture">发送</button></section></aside>`;
  await withControllers(html, { "help-ai-prompt": HelpAiPromptController }, async ({ document }) => {
    const ask = document.querySelector("#ask");
    const panel = document.querySelector("#panel");
    const thread = document.querySelector("#thread");
    const empty = document.querySelector("#empty");
    const input = document.querySelector("textarea");
    const send = document.querySelector("#send");
    let sends = 0;
    send.addEventListener("click", () => { sends += 1; });
    assert.equal(ask.hidden, false);
    assert.equal(panel.hidden, true);
    assert.equal(thread.hidden, true);
    ask.click();
    assert.equal(ask.hidden, true);
    assert.equal(panel.hidden, false);
    assert.equal(thread.hidden, true);
    input.value = "   ";
    send.click();
    assert.equal(sends, 0);
    assert.equal(thread.hidden, true);
    assert.equal(empty.hidden, false);
    input.value = "如何重置密码？";
    send.click();
    assert.equal(sends, 1);
    assert.equal(thread.hidden, false);
    assert.equal(empty.hidden, true);
    let enters = 0;
    input.addEventListener("keydown", () => { enters += 1; });
    input.value = "";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    assert.equal(enters, 0);
    input.value = "下一问";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    assert.equal(enters, 1);
  });
});

test("shell persists theme choice and dismisses menus accessibly", async () => {
  await withControllers('<body data-controller="help-ui"><button id="theme" data-action="help-ui#toggleTheme" data-help-ui-target="themeToggle">Theme</button><details data-help-menu open><summary>Menu</summary><a href="/article">Article</a></details><button id="outside">Outside</button></body>', { "help-ui": HelpUiController }, async ({ dom, document }) => {
    document.documentElement.dataset.theme = "light";
    document.querySelector("#theme").click();
    assert.equal(document.documentElement.dataset.theme, "dark");
    assert.equal(localStorage.getItem("help-theme"), "dark");
    assert.equal(document.querySelector("#theme").getAttribute("aria-pressed"), "true");
    const menu = document.querySelector("details");
    menu.open = true;
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(menu.open, false);
    assert.equal(document.activeElement, menu.querySelector("summary"));
    menu.open = true;
    document.querySelector("#outside").click();
    assert.equal(menu.open, false);
    menu.open = true;
    document.dispatchEvent(new dom.window.Event("turbo:before-cache"));
    assert.equal(menu.open, false);
  });
});

test("article images open with the keyboard and restore focus when the dialog closes", async () => {
  await withControllers('<body data-help-ui-image-open-value="View image" data-help-ui-image-close-value="Close"><article data-controller="images-viewer"><img id="preview" src="/image.png" alt="Settings screen"><a href="/original.png"><img id="linked" src="/linked.png" alt="Linked image"></a></article></body>', { "images-viewer": ImagesViewerController }, async ({ dom, document }) => {
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; this.querySelector("button").focus(); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event("close")); };
    const image = document.querySelector("#preview");
    assert.equal(image.getAttribute("role"), "button");
    assert.equal(image.tabIndex, 0);
    assert.equal(image.getAttribute("aria-label"), "View image: Settings screen");
    assert.equal(document.querySelector("#linked").hasAttribute("tabindex"), false);
    image.focus();
    image.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const dialog = document.querySelector("dialog");
    assert.equal(dialog.open, true);
    assert.equal(dialog.querySelector("img").alt, "Settings screen");
    dialog.querySelector("button").click();
    assert.equal(document.querySelector("dialog"), null);
    assert.equal(document.activeElement, image);
    image.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    document.dispatchEvent(new dom.window.Event("turbo:before-cache"));
    assert.equal(document.querySelector("dialog"), null);
  });
});
