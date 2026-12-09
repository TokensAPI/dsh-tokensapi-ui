import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import { apply } from "../src/index.ts";

type Handler = (endpoint: string, payload: unknown, signal: AbortSignal) => Promise<unknown>;

/** Record every `ctx.inject` of the Host half, then run each callback against fake services. */
function mount() {
  const injects: Array<{ deps: string[]; callback: (scoped: unknown) => void }> = [];
  const channels = new Map<string, { deps: string[]; handler: Handler }>();
  const ctx = {
    logger: { info: vi.fn(), warn: vi.fn() },
    inject: (deps: string[], callback: (scoped: unknown) => void) => { injects.push({ deps, callback }); },
  };
  apply(ctx as unknown as Context);
  for (const { deps, callback } of injects) {
    const scoped = {
      logger: ctx.logger,
      effect: (factory: () => unknown) => factory(),
      connection: { rpc: { handle: (channel: string, handler: Handler) => { channels.set(channel, { deps, handler }); return async () => {}; } } },
      credentials: { resolve: async () => undefined },
      skills: { registerProvider: () => () => {} },
      schedule: {}, sessionPersistence: {}, sessionController: {}, workspaceRegistry: { archivedSessionIds: [] },
    };
    callback(scoped);
  }
  return channels;
}

// The automation migration reads $DSH_HOME; never let it look at a real home.
const previousHome = process.env.DSH_HOME;
let home = "";
beforeAll(() => { home = mkdtempSync(join(tmpdir(), "tokens-ui-host-")); process.env.DSH_HOME = home; });
afterAll(() => {
  if (previousHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previousHome;
  rmSync(home, { recursive: true, force: true });
});
afterEach(() => {
  delete process.env.TOKENSCOWORK_VERSION;
});

describe("Host RPC channels", () => {
  it("serves every channel only once the WebServer is there (DSH 0.2.3 refuses earlier)", () => {
    const channels = mount();
    expect([...channels.keys()].sort()).toEqual(["/tokens-product", "/tokens-skills", "/tokens-theme"]);
    for (const [channel, { deps }] of channels) expect(deps, channel).toEqual(expect.arrayContaining(["connection", "webServer"]));
  });

  it("answers the product version the desktop shell set, and nothing it does not recognise", async () => {
    process.env.TOKENSCOWORK_VERSION = "0.8.0-alpha.0.20261209.76";
    const product = mount().get("/tokens-product")!;
    const signal = new AbortController().signal;
    expect(await product.handler("identity", {}, signal)).toEqual({ ok: true, value: { version: "0.8.0-alpha.0.20261209.76" } });
    expect(await product.handler("other", {}, signal)).toMatchObject({ ok: false });
    process.env.TOKENSCOWORK_VERSION = "not a version";
    expect(await mount().get("/tokens-product")!.handler("identity", {}, signal)).toEqual({ ok: true, value: {} });
  });
});
