// ShirCode headless runner. The only transport is the pair of inherited pipes.
// No environment discovery, default tools, provider keys or project auto-loading.
import { createInterface } from "node:readline"
import { Effect } from "effect"
import z from "zod"
import { Runner } from "./effect/runner"
import { Tool } from "./tool/tool"
import { evaluate } from "./permission/evaluate"
import { Token } from "./util/token"
import pkg from "../package.json"

const identity = {
  name: "ShirCode", version: pkg.version, protocol: 1,
  upstream: "cc50b778eb1dfb909b667af0d08d26ba88e8e529",
}
const output = (obj: unknown) => process.stdout.write(JSON.stringify(obj) + "\n")
const modes = z.enum(["text", "code", "plan", "review", "research", "execute", "auto"])
const request = z.object({
  mode: modes, query: z.string().max(32000).default(""),
  evidence: z.boolean().default(false), workspace: z.boolean().default(false),
  budget: z.number().int().min(1).max(10).default(8),
}).strict()
type Job = z.infer<typeof request>
type Role = "主控" | "规划" | "检索" | "研究" | "独立复核" | "编程" | "综合"
const labels = {
  generate:"生成回复", workspace:"读取已授权工程", search:"检索授权资料", read:"核对原文",
  plan:"制定计划", decide:"选择补查方向", draft:"整理材料", review:"独立核对", final:"整合报告",
}
const schema = z.object({
  query: z.string().max(32000).optional(), index: z.number().int().min(1).max(12).optional(),
}).strict()
type Params = z.infer<typeof schema>
type Channel = (id: number, tool: keyof typeof labels, args: Params) => Promise<string>

function rules(job: Job) {
  const rules = [{permission:"*", pattern:"*", action:"deny" as "deny" | "allow"}]
  function allow(tool: keyof typeof labels, role: Role) {
    rules.push({permission:tool, pattern:role, action:"allow"})
  }
  if (job.mode === "text" || job.mode === "code") {
    allow("generate", job.mode === "text" ? "主控" : "编程")
    return rules
  }
  if (job.workspace) allow("workspace","主控")
  if (job.evidence) {
    allow("search","检索")
    allow("read","检索")
    allow("decide","规划")
  }
  allow("plan","规划")
  allow("draft","研究")
  allow("review","独立复核")
  allow("final","综合")
  return rules
}

export async function task(job: Job, channel: Channel, step: typeof output) {
  const permissions = rules(job)
  const used = new Set<Role>()
  const abort = new AbortController()
  let count = 0
  async function run(agent: Role, tool: keyof typeof labels, args: Params = {}) {
    if (evaluate(tool, agent, permissions).action !== "allow") throw Error("denied")
    if (++count > job.budget) throw Error("budget")
    const id = count
    used.add(agent)
    step({event:"step", agent, step:labels[tool], seq:id})
    const action = Tool.define(tool, {
      description:labels[tool], parameters:schema,
      async execute(params) {
        const data = await channel(id,tool,params)
        return {title:labels[tool], output:data, metadata:{}}
      },
    })
    const impl = await action.init()
    const result = await impl.execute(args, {
      agent, sessionID:"shircode" as never, messageID:String(id) as never, abort:abort.signal, messages:[],
      metadata(){}, async ask(){throw Error("denied")},
    })
    return result.output
  }
  if (job.mode === "text" || job.mode === "code") {
    const text = await run(job.mode === "text" ? "主控" : "编程","generate")
    return {text, agents:[...used], mode:job.mode}
  }
  const mode = job.mode === "auto"
    ? (job.evidence ? "research" : job.workspace || Token.estimate(job.query) > 100 ? "review" : "plan")
    : job.mode
  if (job.workspace) await run("主控","workspace")
  if (job.evidence) {
    let hits = await run("检索","search",{query:job.query})
    if (mode === "research" || mode === "execute") {
      const decision = await run("规划","decide")
      // The model can suggest one follow-up query and an existing citation only.
      // It never selects tools, permissions, URLs, paths, profiles or task budgets.
      const choice = z.object({query:z.string().max(180).optional(), index:z.number().int().min(0).max(10).optional()}).strict()
      const parsed = choice.safeParse(JSON.parse(decision))
      const extra = parsed.data?.query?.trim()
      if (extra && extra.toLowerCase() !== job.query.trim().toLowerCase())
        hits = await run("检索","search",{query:extra})
      const n = Number(hits)
      if (n>0) {
        const index = parsed.data?.index || 1
        await run("检索","read",{index:index <= n ? index : 1})
      }
    }
  }
  let text = ""
  if (mode === "plan") text = await run("规划","plan")
  else {
    if (mode === "execute") await run("规划","plan")
    await run("研究","draft")
    // The second reader gets the primary documents without the first reader's answer.
    await run("独立复核","review")
    text = await run("综合","final")
  }
  return {text, agents:[...used], mode}
}

async function main() {
  if (process.argv.includes("--version")) return output(identity)
  if (!process.argv.includes("--stdio")) throw Error("stdio")
  const lines = createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false})[Symbol.asyncIterator]()
  const next = async () => {
    const item = await lines.next()
    if (item.done || item.value.length > 14000000) throw Error("frame")
    return JSON.parse(item.value)
  }
  output({event:"ready", ...identity})
  const job = request.parse(await next())
  const channel: Channel = async (id,tool,args) => {
    output({event:"call",id,tool,args})
    const frame = z.object({id:z.literal(id), result:z.string().max(2100000)}).strict().parse(await next())
    return frame.result
  }
  const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const scope = yield* Effect.scope
    const runner = Runner.make<Awaited<ReturnType<typeof task>>>(scope)
    return yield* runner.ensureRunning(Effect.promise(() => task(job, channel, output)))
  })))
  await new Promise<void>((resolve) => process.stdout.write(JSON.stringify({event:"done", ...result}) + "\n", () => resolve()))
}
if (import.meta.main) main().then(() => process.exit(0), () => {
  process.stdout.write('{"event":"error","error":"shircode_protocol"}\n', () => process.exit(1))
})
