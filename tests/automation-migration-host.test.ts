import { describe, expect, it, vi } from "vitest"
import type { Context } from "@deepseek-ai/cordis"
import { nativeMigrationTarget, typedCreateRequest } from "../src/automation-migration-host.ts"
import type { AutomationTask } from "../src/shared/automation-contract.ts"

const task = { name: "日报", originSessionId: "origin", projectPath: "C:/work" } as AutomationTask
function fixture() {
  const stored = new Map<string, { header: { origin?: string; cwd?: string }; formatStatus?: string }>()
  const services = {
    schedule: { catalog: vi.fn(async () => []), create: vi.fn(async () => ({ id: "schedule-1" })) },
    sessionPersistence: { stat: vi.fn(async (id: string) => stored.get(id)), flush: vi.fn(async () => {}) },
    sessionController: {
      create: vi.fn(async ({ sessionId }: { sessionId: string }) => { stored.set(sessionId, { header: { cwd: "C:/work" } }); return { sessionId } }),
      rename: vi.fn(async () => {}),
    },
    workspaceRegistry: { archivedSessionIds: [] as string[] },
  }
  const target = nativeMigrationTarget({ get: (key: keyof typeof services) => services[key] } as unknown as Context)
  return { stored, services, target }
}
describe("native migration session binding", () => {
  it("keeps an existing usable original session without activating it", async () => {
    const h = fixture(); h.stored.set("origin", { header: { cwd: "C:/work" } })
    expect(await h.target.ensureSession(task, "dedicated")).toBe("origin")
    expect(h.services.sessionController.create).not.toHaveBeenCalled()
  })
  it.skipIf(process.platform !== "win32")("accepts equivalent Windows directory spellings", async () => {
    const h = fixture(); h.stored.set("origin", { header: { cwd: "c:\\WORK" } })
    expect(await h.target.ensureSession(task, "dedicated")).toBe("origin")
    expect(h.services.sessionController.create).not.toHaveBeenCalled()
  })
  it.each(["missing", "archived", "subagent", "wrong-directory", "old-format"])("creates a named durable dedicated session for %s origins", async reason => {
    const h = fixture()
    if (reason !== "missing") h.stored.set("origin", { header: { cwd: reason === "wrong-directory" ? "C:/other" : "C:/work", origin: reason === "subagent" ? "subagent" : undefined }, formatStatus: reason === "old-format" ? "migration-required" : "current" })
    if (reason === "archived") h.services.workspaceRegistry.archivedSessionIds.push("origin")
    expect(await h.target.ensureSession(task, "dedicated")).toBe("dedicated")
    expect(h.services.sessionController.create).toHaveBeenCalledWith({ sessionId: "dedicated", cwd: "C:/work" })
    expect(h.services.sessionPersistence.flush).toHaveBeenCalledOnce()
    await h.target.ensureSession(task, "dedicated")
    expect(h.services.sessionController.create).toHaveBeenCalledOnce()
  })
  it("does not turn storage read errors into new sessions", async () => {
    const h = fixture(); h.services.sessionPersistence.stat.mockRejectedValue(new Error("disk unavailable"))
    await expect(h.target.ensureSession(task, "dedicated")).rejects.toThrow("disk unavailable")
    expect(h.services.sessionController.create).not.toHaveBeenCalled()
  })
})

describe("native migration on the DSH 0.2.3 schedule API", () => {
  function typedFixture(rows: Array<{ id: string; prompt: string; target?: { kind: string; sessionId?: string } }> = []) {
    const schedule = {
      catalog: vi.fn(async () => rows),
      create: vi.fn(async () => ({ id: "schedule-typed" })),
      view: vi.fn(async () => undefined),
    }
    const services = {
      schedule,
      sessionPersistence: { stat: vi.fn(async () => undefined), flush: vi.fn(async () => {}) },
      sessionController: { create: vi.fn(), rename: vi.fn() },
      workspaceRegistry: { archivedSessionIds: [] as string[] },
    }
    return { schedule, target: nativeMigrationTarget({ get: (key: keyof typeof services) => services[key] } as unknown as Context) }
  }

  it("creates with typed timing and a session target, no acting Agent", async () => {
    const h = typedFixture()
    const request = { title: "日报", prompt: "p", daily: { time: "09:30:00", time_zone: "Asia/Shanghai" } }
    expect(await h.target.create("session-a", request)).toEqual({ id: "schedule-typed" })
    expect(h.schedule.create).toHaveBeenCalledWith({
      title: "日报", prompt: "p",
      timing: { kind: "daily", daily: { time: "09:30:00", time_zone: "Asia/Shanghai" } },
      target: { kind: "session", sessionId: "session-a" },
    }, undefined)
  })

  it.each([
    [{ at: "2027-01-01T00:00:00.000Z" }, { kind: "at", at: "2027-01-01T00:00:00.000Z" }],
    [{ after_seconds: 60 }, { kind: "after", after_seconds: 60 }],
    [{ weekly: { time: "08:00:00", time_zone: "UTC", weekdays: [1] } }, { kind: "weekly", weekly: { time: "08:00:00", time_zone: "UTC", weekdays: [1] } }],
    [{ cron: { expression: "0 8 31 * *", time_zone: "UTC" } }, { kind: "cron", cron: { expression: "0 8 31 * *", time_zone: "UTC" } }],
  ])("maps %o to typed timing", (selector, timing) => {
    expect(typedCreateRequest("s", { title: "t", prompt: "p", ...selector }).timing).toEqual(timing)
  })

  it("refuses a request without any timing", () => {
    expect(() => typedCreateRequest("s", { title: "t", prompt: "p" })).toThrow("缺少执行时间")
  })

  it("reads the delivery Session from the row's target", async () => {
    const h = typedFixture([
      { id: "a", prompt: "x", target: { kind: "session", sessionId: "s1" } },
      { id: "b", prompt: "y", target: { kind: "new" } },
    ])
    expect(await h.target.catalog()).toEqual([
      { id: "a", prompt: "x", sessionId: "s1" },
      { id: "b", prompt: "y", sessionId: "" },
    ])
  })

  it("keeps the 0.2.1 call shape where the service has no typed API", async () => {
    const h = fixture()
    await h.target.create("session-a", { title: "t", prompt: "p", after_seconds: 60 })
    expect(h.services.schedule.create).toHaveBeenCalledWith("session-a", { title: "t", prompt: "p", after_seconds: 60 })
  })
})
