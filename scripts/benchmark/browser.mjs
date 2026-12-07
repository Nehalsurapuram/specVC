// A minimal Chrome DevTools Protocol driver for the benchmark: no extra
// dependencies, works with any installed Chromium browser (Chrome or Edge).
// Every user-facing interaction goes through `click` or `type`, which count it.

import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const CANDIDATES = [
  process.env.BENCH_BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function launch({ port = 9351, width = 1440, height = 1000 } = {}) {
  const executable = CANDIDATES.find((path) => existsSync(path))
  if (!executable) throw new Error("No Chromium browser found. Set BENCH_BROWSER to its executable.")
  const profile = mkdtempSync(join(tmpdir(), "webintentos-bench-"))
  const child = spawn(executable, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", `--window-size=${width},${height}`, "about:blank"], { stdio: "ignore" })
  let targets
  for (let i = 0; i < 60 && !targets; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
    } catch {
      await sleep(250)
    }
  }
  if (!targets) throw new Error("The browser did not start.")
  const ws = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl)
  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }))
  let id = 0
  const pending = new Map()
  const listeners = new Map()
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    } else if (message.method) {
      for (const listener of listeners.get(message.method) ?? []) listener(message.params)
    }
  })
  const on = (method, listener) => {
    listeners.set(method, [...(listeners.get(method) ?? []), listener])
    return () => listeners.set(method, (listeners.get(method) ?? []).filter((entry) => entry !== listener))
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id
      pending.set(n, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)))
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  await send("Page.enable")
  await send("Runtime.enable")
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })

  async function close() {
    ws.close()
    child.kill()
    await sleep(800)
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      // The browser may still hold files for a moment; the OS cleans its temp folder.
    }
  }

  return { send, on, close }
}

/** A page session that counts the interactions it performs. */
export class Page {
  constructor(send) {
    this.send = send
    this.counts = { navigations: 0, clicks: 0, typed: 0, keys: 0 }
  }

  resetCounts() {
    this.counts = { navigations: 0, clicks: 0, typed: 0, keys: 0 }
  }

  /** User interactions: every click, every field typed into and every key like Enter or Escape. Navigations by URL count as one (typing an address). */
  get interactions() {
    return this.counts.navigations + this.counts.clicks + this.counts.typed + this.counts.keys
  }

  async eval(expression) {
    const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }

  async setCookie(name, value, url) {
    await this.send("Network.setCookie", { name, value, url })
  }

  /** Not counted: setup navigation before a measured task starts. */
  async goto(url) {
    await this.send("Page.navigate", { url })
  }

  /** Counted: the user types an address or follows a bookmark. */
  async visit(url) {
    this.counts.navigations += 1
    await this.send("Page.navigate", { url })
  }

  async waitFor(predicate, { timeout = 30_000, interval = 100, label = predicate } = {}) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      try {
        const value = await this.eval(predicate)
        if (value) return value
      } catch {
        // The page is navigating; try again.
      }
      await sleep(interval)
    }
    throw new Error(`Timed out waiting for: ${String(label).slice(0, 160)}`)
  }

  /**
   * Finds a visible element by role-ish selector and accessible text, scrolls it into view and
   * clicks its centre with real mouse events. `match` is matched against aria-label, then text.
   */
  async click(selector, match = null, { timeout = 15_000 } = {}) {
    const finder = `(() => {
      const want = ${JSON.stringify(match)};
      const norm = (s) => (s || "").replace(/\\s+/g, " ").trim().toLowerCase();
      const items = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((el) => {
        const r = el.getBoundingClientRect(); const st = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.pointerEvents !== "none" && !el.closest("[inert],[aria-hidden=true]");
      });
      const el = want === null ? items[0] : items.find((e) => norm(e.getAttribute("aria-label")) === norm(want)) || items.find((e) => norm(e.innerText) === norm(want)) || items.find((e) => norm(e.innerText).startsWith(norm(want)));
      if (!el) return null;
      // Wait for hydration: a server-rendered control does nothing until React attaches its handlers.
      if (!Object.keys(el).some((key) => key.startsWith("__reactFiber"))) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`
    const point = await this.waitFor(finder, { timeout, label: `${selector} ${match ?? ""}` })
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 })
    }
    this.counts.clicks += 1
  }

  /**
   * Fills a native date field: one click to focus it and one typed value. Headless Chromium does not
   * route synthetic keystrokes into a date field's segments, so the value is set the way the browser
   * does after typing (value, then input and change events).
   */
  async typeDate(selector, isoDate) {
    await this.click(selector)
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(isoDate)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`)
    this.counts.typed += 1
  }

  /** Focuses a field (one click) and types text into it (one typed value). */
  async type(selector, text, { clear = true } = {}) {
    await this.click(selector)
    if (clear) {
      await this.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: process.platform === "darwin" ? 4 : 2 })
      await this.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: process.platform === "darwin" ? 4 : 2 })
    }
    await this.send("Input.insertText", { text })
    this.counts.typed += 1
  }

  /** Types into whatever has focus (a dialog that focuses its own field). One typed value, no click. */
  async typeIntoFocus(text) {
    await this.send("Input.insertText", { text })
    this.counts.typed += 1
  }

  /** A keyboard shortcut such as Ctrl/Cmd+K: one key press. */
  async shortcut(key) {
    const modifiers = process.platform === "darwin" ? 4 : 2
    const code = `Key${key.toUpperCase()}`
    await this.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) })
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) })
    this.counts.keys += 1
  }

  async press(key) {
    const codes = { Enter: ["Enter", 13], Escape: ["Escape", 27], Tab: ["Tab", 9] }
    const [code, keyCode] = codes[key]
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode })
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode })
    this.counts.keys += 1
  }
}

export { sleep }
