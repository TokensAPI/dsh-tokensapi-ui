import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { productVersion } from "../src/shared/product-identity.ts"
import { observeProductIdentity, resetProductIdentity, shortVersion } from "../src/client/shell/product-identity.ts"
import { TokensBrandName, TokensProductVersion } from "../src/client/shell/BrandSlots.tsx"

describe("product version", () => {
  it.each(["0.8.0", "0.8.0-alpha.0", "0.8.0-alpha.0.20261209.76", " 0.8.1 "])("accepts %s", value => {
    expect(productVersion(value)).toBe(value.trim())
  })
  it.each([undefined, "", "latest", "0.8", "0.8.0 <script>", 8, "0.2.3-alpha.4-da0d984-dirty-and-a-very-long-suffix-over-the-limit"])("rejects %o", value => {
    expect(productVersion(value)).toBeUndefined()
  })
})

describe("short version", () => {
  it.each([["0.8.0", "0.8.0"], ["0.8.0-alpha.0.20261209.76", "0.8.0"], ["1.12.3+build", "1.12.3"]])("%s → %s", (full, short) => {
    expect(shortVersion(full)).toBe(short)
  })
})

describe("product identity in the sidebar wordmark", () => {
  it("renders the version slot after the name", () => {
    const children = TokensBrandName().props.children
    expect(children.at(-1).type).toBe(TokensProductVersion)
  })

  it("reads once, again on reconnect, and ignores a stale answer", async () => {
    resetProductIdentity()
    let reset: (() => void) | undefined
    const answers = [
      new Promise<{ version?: string }>(resolve => setTimeout(() => resolve({ version: "0.8.0-alpha.0" }), 20)),
      Promise.resolve({ version: "0.8.0-alpha.1" }),
    ]
    const read = vi.fn(() => answers.shift()!)
    const stop = observeProductIdentity({ read, onConnectionReset: listener => { reset = listener; return () => { reset = undefined } } })
    reset?.()
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(read).toHaveBeenCalledTimes(2)
    // The first, slower answer belongs to the old connection and must not win.
    const markup = renderToStaticMarkup(createElement(TokensProductVersion))
    // The wordmark shows the release number; the full version is the tooltip and the data attribute.
    expect(markup).toContain(">0.8.0<")
    expect(markup).toContain('title="0.8.0-alpha.1"')
    expect(markup).toContain('data-tokens-product-version="0.8.0-alpha.1"')
    stop()
    expect(reset).toBeUndefined()
  })

  it("leaves the version unknown when the Host does not serve the channel", async () => {
    resetProductIdentity()
    const stop = observeProductIdentity({ read: () => Promise.reject(new Error("no channel")), onConnectionReset: () => () => {} })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(renderToStaticMarkup(createElement(TokensProductVersion))).toBe("")
    stop()
  })
})
