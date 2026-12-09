import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type { Context } from "@deepseek-ai/cordis"
import { type MigrationTarget, type NativeRequest, type NativeTask } from "./automation-migration.ts"

import { runStartupMigration } from "./automation-migration-startup.ts"

// Public DSH 0.2 service boundaries. Kept structural because the theme also
// builds against the 0.1 client SDK; never reach into private storage/runtime.
/** DSH 0.2.1: one flat request with a selector field, addressed to a Session; rows carry `sessionId`. */
interface LegacySchedule {
  catalog(): Promise<NativeTask[]>
  create(sessionId: string, request: NativeRequest): Promise<{ id: string }>
}
/** DSH 0.2.3: `create(request, actorSessionId?)` with typed `timing` and `target`; rows carry `target`. */
export type TypedTiming =
  | { kind: "at"; at: string } | { kind: "after"; after_seconds: number }
  | { kind: "daily"; daily: { time: string; time_zone: string } }
  | { kind: "weekly"; weekly: { time: string; time_zone: string; weekdays: number[] } }
  | { kind: "cron"; cron: { expression: string; time_zone: string } }
export interface TypedCreateRequest {
  title: string; prompt: string; timing: TypedTiming
  target: { kind: "session"; sessionId: string }
}
interface TypedSchedule {
  catalog(): Promise<Array<{ id: string; prompt: string; target?: { kind: string; sessionId?: string } }>>
  create(request: TypedCreateRequest, actorSessionId?: string): Promise<{ id: string }>
  view(request: { id: string }): Promise<unknown>
}
type ScheduleService = LegacySchedule | TypedSchedule

/** 0.2.3 added per-task reads (`view`) together with the typed create; 0.2.1 has neither. */
function isTypedSchedule(schedule: ScheduleService): schedule is TypedSchedule {
  return typeof (schedule as Partial<TypedSchedule>).view === "function"
}

/** Map the migration's flat request onto 0.2.3's typed timing, delivered to one existing Session. */
export function typedCreateRequest(sessionId: string, request: NativeRequest): TypedCreateRequest {
  const { title, prompt } = request
  const timing: TypedTiming = request.at !== undefined ? { kind: "at", at: request.at }
    : request.after_seconds !== undefined ? { kind: "after", after_seconds: request.after_seconds }
    : request.daily !== undefined ? { kind: "daily", daily: request.daily }
    : request.weekly !== undefined ? { kind: "weekly", weekly: request.weekly }
    : request.cron !== undefined ? { kind: "cron", cron: request.cron }
    : (() => { throw new Error("迁移请求缺少执行时间。") })()
  return { title, prompt, timing, target: { kind: "session", sessionId } }
}

interface MigrationServices {
  schedule: ScheduleService
  sessionPersistence: {
    stat(id: string): Promise<{ header: { origin?: string; cwd?: string }; formatStatus?: string } | undefined>
    flush(): Promise<void>
  }
  sessionController: {
    create(request: { sessionId: string; cwd?: string }): Promise<{ sessionId: string }>
    rename(request: { sessionId: string; title: string }): Promise<unknown>
  }
  workspaceRegistry: { archivedSessionIds: readonly string[] }
}

export function nativeMigrationTarget(ctx: Context): MigrationTarget {
  const services = Object.fromEntries(["schedule", "sessionPersistence", "sessionController", "workspaceRegistry"].map(key => [key, ctx.get(key)])) as unknown as MigrationServices
  const { schedule, sessionPersistence, sessionController, workspaceRegistry } = services
  const directoryKey = (path: string) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path)
  return {
    async catalog() {
      if (!isTypedSchedule(schedule)) return schedule.catalog()
      // A `new` target has no fixed Session; the migration only ever creates `session` targets.
      return (await schedule.catalog()).map(row => ({ id: row.id, prompt: row.prompt, sessionId: row.target?.sessionId ?? "" }))
    },
    create: (id, request) => isTypedSchedule(schedule)
      // No acting Agent: the migration is a Host-side import, like a human caller.
      ? schedule.create(typedCreateRequest(id, request), undefined)
      : schedule.create(id, request),
    async ensureSession(task, dedicatedId) {
      const usable = async (id: string): Promise<boolean> => {
        if (workspaceRegistry.archivedSessionIds.includes(id)) return false
        const stored = await sessionPersistence.stat(id)
        return stored !== undefined && stored.formatStatus !== "migration-required" && stored.header.origin !== "subagent"
          && (task.projectPath === undefined || (stored.header.cwd !== undefined && directoryKey(stored.header.cwd) === directoryKey(task.projectPath)))
      }
      if (task.originSessionId && await usable(task.originSessionId)) return task.originSessionId
      if (await usable(dedicatedId)) return dedicatedId
      // A pre-existing but unusable dedicated ID is not silently replaced on retry.
      if (await sessionPersistence.stat(dedicatedId)) throw new Error("迁移专用会话已归档或不可用，请检查会话后重试。")
      const created = await sessionController.create({ sessionId: dedicatedId, ...(task.projectPath ? { cwd: task.projectPath } : {}) })
      if (created.sessionId !== dedicatedId) throw new Error("客户端未采用迁移专用会话 ID，已停止以避免重复建会话。")
      await sessionController.rename({ sessionId: dedicatedId, title: `自动化 · ${task.name}`.slice(0, 120) })
      await sessionPersistence.flush()
      return dedicatedId
    },
  }
}

export function installAutomationMigration(ctx: Context): void {
  const file = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "tokens-automation", "ledger-v1.json")
  ctx.inject(["schedule", "sessionPersistence", "sessionController", "workspaceRegistry"], scoped => {
    const abort = new AbortController()
    scoped.effect(() => () => abort.abort(), "tokens-core: stop automation migration")
    // Background only: never reject plugin startup, and never retry automatically.
    void runStartupMigration(file, () => nativeMigrationTarget(scoped), { signal: abort.signal }).then(result => {
      if (result.state === "stopped") scoped.logger.warn("旧自动化迁移已停止，不影响客户端使用，也不会自动重试。原始数据和诊断记录保留在 tokens-automation 目录。")
    }).catch(() => { /* Migration must never escape into plugin lifecycle. */ })
  })
}
