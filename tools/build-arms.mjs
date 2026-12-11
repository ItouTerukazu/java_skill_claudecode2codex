// Build arms A/D/E from a checkout of automationjp/agentic-plugins at the fixed revision,
// then write per-file SHA-256 manifests. No network access, no model calls.
//
// usage: node tools/build-arms.mjs <agentic-plugins checkout at fixed revision>
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REVISION = "64d09501f75d0cd734a6e63e6ea9089474416181";
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = resolve(process.argv[2] ?? "");
if (!process.argv[2] || !existsSync(join(src, "plugins/java-implementation"))) {
  console.error("usage: node tools/build-arms.mjs <agentic-plugins checkout>");
  process.exit(1);
}
const head = execFileSync("git", ["-C", src, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (head !== REVISION) throw new Error(`checkout is at ${head}, expected ${REVISION}`);
const dirty = execFileSync("git", ["-C", src, "status", "--porcelain", "plugins/java-implementation"], { encoding: "utf8" }).trim();
if (dirty) throw new Error("plugins/java-implementation has local changes");

const sha = b => createHash("sha256").update(b).digest("hex");
const walk = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const posix = p => p.split(sep).join("/");

// The plugin is copied without evals/: cases.json holds the grading criteria.
const PLUGIN = "java-implementation";
const armsDir = join(repoRoot, "arms");
const pluginSrc = join(src, "plugins/java-implementation");
const clearDir = dir => {
  // Empty the directory rather than deleting it: on Windows a directory that is some
  // process's working directory cannot be removed.
  mkdirSync(dir, { recursive: true });
  for (const n of readdirSync(dir)) rmSync(join(dir, n), { recursive: true, force: true });
};
const copyPlugin = dest => {
  clearDir(dest);
  cpSync(pluginSrc, dest, { recursive: true, filter: p => !posix(relative(pluginSrc, p)).startsWith("evals") });
};

// Arm E removals (relative to skills/java-implementation): the 188-rule ontology, its
// JSON support files, module/rule indexes, the CLI and its docs/assets. SKILL.md is replaced
// by tools/arm-e/SKILL.md, which drops the CLI/ontology passages only.
const E_REMOVE = [
  "java-cli",
  "references/modules",
  "references/cko-core-crosswalk-v0.6.0.json",
  "references/context.schema.json",
  "references/evidence-sources.json",
  "references/module.schema.json",
  "references/ontology.json",
  "references/ontology.schema.json",
  "references/rule-content-history.json",
  "references/rule-content-history.schema.json",
  "references/rule-history.json",
  "references/rule-history.schema.json",
  "references/source-reviews.json",
  "references/source-reviews.schema.json",
  "references/technology-catalog.json",
  "references/technology-catalog.schema.json",
  "references/cli.md",
  "references/context.md",
  "references/module-index.md",
  "references/rule-index.md",
  "references/technology-knowledge.md",
  "references/evidence-ledger.md",
  "assets/context.example.json",
  "assets/evidence-report.schema.json",
  "assets/policy.example.json",
  "assets/policy.schema.json"
];

const manifest = (arm, removed = []) => {
  const root = join(armsDir, arm);
  const files = existsSync(root) ? walk(root).map(p => posix(relative(root, p))).sort() : [];
  const entries = files.map(f => ({ path: f, sha256: sha(readFileSync(join(root, f))) }));
  const tree = sha(entries.map(e => `${e.sha256}  ${e.path}\n`).join(""));
  writeFileSync(join(armsDir, `${arm}.manifest.json`), JSON.stringify({
    arm, source_repository: "automationjp/agentic-plugins", source_revision: REVISION,
    tree_sha256: tree, file_count: entries.length, removed_from_D: removed, files: entries
  }, null, 2) + "\n");
  return tree;
};

mkdirSync(armsDir, { recursive: true });

// A: no skill. An empty directory is kept so every arm has the same shape.
rmSync(join(armsDir, "A"), { recursive: true, force: true });
mkdirSync(join(armsDir, "A"), { recursive: true });
writeFileSync(join(armsDir, "A", ".gitkeep"), "");

// D: the whole current skill.
copyPlugin(join(armsDir, "D", PLUGIN));

// E: reduced skill.
const eRoot = join(armsDir, "E", PLUGIN);
copyPlugin(eRoot);
const eSkill = join(eRoot, "skills/java-implementation");
const removed = [];
for (const r of E_REMOVE) {
  const p = join(eSkill, r);
  if (!existsSync(p)) throw new Error(`arm E: ${r} not found`);
  const st = statSync(p);
  const paths = st.isDirectory() ? walk(p) : [p];
  for (const f of paths) removed.push({ path: posix(relative(join(armsDir, "E"), f)), sha256: sha(readFileSync(f)) });
  rmSync(p, { recursive: true });
}
const originalSkill = readFileSync(join(eSkill, "SKILL.md"));
writeFileSync(join(eSkill, "SKILL.md"), readFileSync(join(repoRoot, "tools/arm-e/SKILL.md")));
removed.push({ path: `${PLUGIN}/skills/java-implementation/SKILL.md (replaced by tools/arm-e/SKILL.md)`, sha256: sha(originalSkill) });

const trees = { A: manifest("A"), D: manifest("D"), E: manifest("E", removed.sort((a, b) => a.path.localeCompare(b.path))) };
console.log(JSON.stringify(trees, null, 2));
