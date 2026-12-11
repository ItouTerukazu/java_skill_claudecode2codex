// Run Claude Code answer sessions for the packets of one execution plan.
// Each packet: fresh empty working directory outside this repository, fresh session,
// the arm's plugin copied outside this repository, only the case prompt on stdin.
//
// usage:
//   node tools/run-answers.mjs --plan plans/stage1-compare1-A-vs-E.plan.json \
//        --settings settings/stage1-compare1-A-vs-E.json \
//        [--selection settings/stage1-selection.json] [--case ID] [--limit N] [--dry-run]
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.plan || !args.settings) {
  console.error("usage: node tools/run-answers.mjs --plan <plan.json> --settings <settings.json> [--selection <json>] [--case ID] [--limit N] [--dry-run]");
  process.exit(1);
}

// Fixed answer-session conditions. They must match settings.conditions.
const MODEL = "claude-opus-5-5";
const EFFORT = "high";
const TOOLS = "Read,Glob,Grep,Skill";
const TIMEOUT_MS = 20 * 60 * 1000;
const CLAUDE_VERSION = "2.1.345";
// Built-in plugins load unevenly between runs; switch them all off so every arm sees the same host.
const ISOLATION_SETTINGS = JSON.stringify({ enabledPlugins: Object.fromEntries(
  ["agents-md", "telemetry", "privacy", "plugin-authoring", "verbs"].map(n => [`cc-plugin-${n}@builtin`, false])) });

const sha = b => createHash("sha256").update(b).digest("hex");
const posix = p => p.split(sep).join("/");
const walk = dir => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const home = homedir();
const scrub = s => s.split(home).join("~").split(posix(home)).join("~").split(home.replaceAll("\\", "\\\\")).join("~");
// Also hide the account name inside derived paths (e.g. ~/.claude/projects/C--Users-<name>-...).
const user = basename(home);
const scrubUser = s => scrub(s).split(`-Users-${user}-`).join("-Users-USER-").split(`Users\\${user}`).join("Users\\USER").split(`Users\\\\${user}`).join("Users\\\\USER").split(`Users/${user}`).join("Users/USER");

const plan = JSON.parse(readFileSync(resolve(repo, args.plan), "utf8"));
const settings = JSON.parse(readFileSync(resolve(repo, args.settings), "utf8"));
if (settings.conditions.model !== MODEL) throw new Error(`settings model ${settings.conditions.model} != ${MODEL}`);
if (!settings.conditions.host.includes(CLAUDE_VERSION)) throw new Error(`settings host does not name Claude Code ${CLAUDE_VERSION}`);
const installed = spawnSync("claude", ["--version"], { encoding: "utf8" }).stdout ?? "";
if (!installed.startsWith(CLAUDE_VERSION + " ")) throw new Error(`installed Claude Code is "${installed.trim()}", expected ${CLAUDE_VERSION}`);
const compare = basename(args.plan).replace(/\.plan\.json$/, "");
const selection = args.selection ? JSON.parse(readFileSync(resolve(repo, args.selection), "utf8")) : null;
const selected = selection ? new Set([...selection.applicable, ...selection.non_applicable_or_unknown]) : null;

const armOf = revision => {
  const m = /^arm-([A-E])@/.exec(revision);
  if (!m) throw new Error(`cannot read arm from revision ${revision}`);
  return m[1];
};

// Stage the arm outside the repository, after checking it against its manifest.
const stageRoot = join(tmpdir(), "jeval-claude-code");
const stageArm = arm => {
  const manifest = JSON.parse(readFileSync(join(repo, "arms", `${arm}.manifest.json`), "utf8"));
  const src = join(repo, "arms", arm);
  const files = walk(src).map(p => posix(relative(src, p))).sort();
  const entries = files.map(f => ({ path: f, sha256: sha(readFileSync(join(src, f))) }));
  const tree = sha(entries.map(e => `${e.sha256}  ${e.path}\n`).join(""));
  if (tree !== manifest.tree_sha256) throw new Error(`arm ${arm} differs from its manifest`);
  const dest = join(stageRoot, "arms", arm);
  rmSync(dest, { recursive: true, force: true });
  cpSync(src, dest, { recursive: true });
  return { tree, pluginDir: arm === "A" ? null : join(dest, "java-implementation") };
};

let packets = plan.packets.filter(p => (!selected || selected.has(p.case_id)) && (!args.case || p.case_id === args.case));
if (args.limit) packets = packets.slice(0, Number(args.limit));
const outDir = join(repo, "runs", "claude-code", compare);
mkdirSync(outDir, { recursive: true });

const staged = {};
for (const arm of new Set(packets.map(p => armOf(p.revision)))) staged[arm] = stageArm(arm);
console.error(`${compare}: ${packets.length} packets; arms ${Object.keys(staged).join(",")}; staged under ${stageRoot}`);

for (const [i, p] of packets.entries()) {
  const arm = armOf(p.revision);
  const name = `${p.case_id}__t${p.trial}__${p.arm}`;
  const outFile = join(outDir, `${name}.json`);
  if (existsSync(outFile)) { console.error(`[${i + 1}/${packets.length}] skip ${name} (exists)`); continue; }
  const sessionId = randomUUID();
  const work = join(stageRoot, "work", sessionId);
  mkdirSync(work, { recursive: true });
  const cli = ["-p", "--model", MODEL, "--effort", EFFORT, "--setting-sources", "project", "--strict-mcp-config",
    "--tools", TOOLS, "--settings", ISOLATION_SETTINGS, "--output-format", "stream-json", "--verbose", "--session-id", sessionId];
  // --add-dir lets Read open the skill's reference files; without it they are refused as outside the working directory.
  if (staged[arm].pluginDir) cli.push("--plugin-dir", staged[arm].pluginDir, "--add-dir", staged[arm].pluginDir);
  if (args["dry-run"]) { console.log(`claude ${cli.join(" ")}  <<< ${p.prompt}`); continue; }

  console.error(`[${i + 1}/${packets.length}] ${name} (arm ${arm})`);
  const started = Date.now();
  const r = spawnSync("claude", cli, { cwd: work, input: p.prompt, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  const wall = Date.now() - started;
  const events = (r.stdout || "").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return { unparsed: l }; } });
  const init = events.find(e => e.type === "system" && e.subtype === "init") ?? {};
  const result = events.find(e => e.type === "result") ?? {};
  const toolUses = events.filter(e => e.type === "assistant").flatMap(e => (e.message?.content ?? []).filter(c => c.type === "tool_use"))
    .map(c => ({ name: c.name, input: JSON.parse(scrubUser(JSON.stringify(c.input ?? {}))) }));
  const u = result.usage ?? {};
  const tokens = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"].reduce((s, k) => s + (u[k] ?? 0), 0);
  const failure = r.error ? String(r.error.message) : (init.claude_code_version && init.claude_code_version !== CLAUDE_VERSION) ? `host version changed to ${init.claude_code_version}` : r.error ? String(r.error.message) : result.is_error ? `result error: ${result.result ?? result.subtype}` : !result.result ? `no result (exit ${r.status})` : null;

  const record = {
    compare, case_id: p.case_id, trial: p.trial, arm: p.arm, arm_label: arm, revision: p.revision,
    arm_tree_sha256: staged[arm].tree, prompt_sha256: sha(p.prompt),
    session_id: result.session_id ?? sessionId, model_reported: init.model ?? null, claude_code_version: init.claude_code_version ?? null,
    plugins: (init.plugins ?? []).map(x => x.name),
    tool_errors: events.filter(e => e.type === "user").flatMap(e => (e.message?.content ?? []).filter(c => c.type === "tool_result" && c.is_error))
      .map(c => scrubUser(JSON.stringify(c.content)).slice(0, 500)), java_skill_listed: (init.skills ?? []).some(s => s.startsWith("java-implementation")),
    skill_invoked: toolUses.some(t => t.name === "Skill" && /java-implementation/.test(JSON.stringify(t.input))),
    tool_uses: toolUses,
    response: result.result == null ? null : scrubUser(result.result), failure,
    tokens: result.usage ? tokens : null, usage: result.usage ?? null,
    duration_ms: result.duration_ms ?? null, wall_ms: wall, cost: result.total_cost_usd ?? null, cost_unit: "USD",
    stderr_tail: scrubUser((r.stderr || "").slice(-2000))
  };
  writeFileSync(outFile, JSON.stringify(record, null, 2) + "\n");
  writeFileSync(join(outDir, `${name}.events.jsonl`), scrubUser(r.stdout || ""));
  rmSync(work, { recursive: true, force: true });
  console.error(`   -> ${failure ? "FAILED: " + failure : "ok"}; skill_invoked=${record.skill_invoked}; tokens=${record.tokens}; ${Math.round(wall / 1000)}s`);
  if (failure && /authenticate|OAuth|login/i.test(failure)) { console.error("authentication failure: stopping"); rmSync(outFile); process.exit(2); }
}
