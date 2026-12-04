import assert from "node:assert/strict";
import test from "node:test";

test("theme changes switch IRO logos and icons", async () => {
  const image = {
    dataset: {
      lightSrc: "assets/iro-2026-logo.png",
      darkSrc: "assets/iro-2026-logo-inverted.png"
    },
    src: ""
  };
  const icon = {
    dataset: {
      lightHref: "assets/iro-2026-logo.png",
      darkHref: "assets/iro-2026-logo-inverted.png"
    },
    href: ""
  };
  let clickHandler;
  const button = {
    addEventListener(event, handler) {
      if (event === "click") clickHandler = handler;
    },
    setAttribute() {}
  };
  const themeColor = { content: "" };
  const storageHandlers = {};
  const originalGlobals = new Map(
    ["document", "localStorage", "window"].map(name => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name)
    ])
  );

  globalThis.document = {
    documentElement: { dataset: {} },
    querySelectorAll(selector) {
      if (selector === "[data-light-src][data-dark-src]") return [image];
      if (selector === "[data-light-href][data-dark-href]") return [icon];
      if (selector === "[data-theme-toggle]") return [button];
      return [];
    },
    querySelector(selector) {
      return selector === 'meta[name="theme-color"]' ? themeColor : null;
    }
  };
  globalThis.localStorage = {
    getItem() {
      return "light";
    },
    setItem(key, value) {
      this.value = value;
    }
  };
  globalThis.window = {
    addEventListener(event, handler) {
      storageHandlers[event] = handler;
    }
  };

  try {
    const { initThemeToggle } = await import("../js/theme.js");
    initThemeToggle();
    assert.equal(image.src, "assets/iro-2026-logo.png");
    assert.equal(icon.href, "assets/iro-2026-logo.png");

    clickHandler();
    assert.equal(document.documentElement.dataset.theme, "dark");
    assert.equal(image.src, "assets/iro-2026-logo-inverted.png");
    assert.equal(icon.href, "assets/iro-2026-logo-inverted.png");
    assert.equal(localStorage.value, "dark");

    storageHandlers.storage({ key: "roboGTheme", newValue: "light" });
    assert.equal(image.src, "assets/iro-2026-logo.png");
    assert.equal(icon.href, "assets/iro-2026-logo.png");
  } finally {
    for (const [key, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
