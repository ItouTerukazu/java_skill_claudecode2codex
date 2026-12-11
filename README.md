# java-implementation スキル評価：Claude Code が回答し、Codex が採点する

計画の正本は Google ドキュメント「java-implementation スキル 実モデル評価計画（Claude Code・Codex 相互採点）」です（要約と相違点は [PLAN.md](PLAN.md)）。このリポジトリは、そのうち **回答ホスト = Claude Code、採点ホスト = Codex** の方向を受け持ちます。逆方向は `java_skill_codex2claudecode` リポジトリで扱います。

## 構成

| パス | 内容 |
| --- | --- |
| `arms/A` | 構成A：スキルなし（空） |
| `arms/D/java-implementation` | 構成D：固定revisionのプラグイン全体（`evals/` は採点基準を含むため除外） |
| `arms/E/java-implementation` | 構成E：縮小案。除外したファイルとSHA-256は `arms/E.manifest.json` の `removed_from_D` |
| `arms/*.manifest.json` | 構成ごとのファイル別SHA-256と tree_sha256 |
| `tools/build-arms.mjs` | 固定revisionのチェックアウトから A/D/E を再生成する |
| `tools/arm-e/SKILL.md` | 構成Eで差し替える SKILL.md（CLI・Ontology への参照だけを削除） |
| `settings/` | 比較ごとの設定（`stage1-*` は反復1、`stage2-*` は反復3）と段階1の課題選択案 |
| `plans/` | `java-evidence-delta-eval.mjs plan` の出力 |
| `runs/claude-code/<比較>/` | 回答の生記録 |
| `blind/` | 盲検化した回答と対応表（対応表は採点ホストに渡さない） |
| `grades/codex/` | 採点結果 |
| `human/` | 伊藤による抜き取り採点 |
| `results/` | results.json、観測JSON（証跡）、集計と audit の出力 |

## 参照する固定revision

課題定義と評価スクリプトは複製せず、`automationjp/agentic-plugins` の `64d09501f75d0cd734a6e63e6ea9089474416181` をこのリポジトリの外にチェックアウトして参照します。

```sh
git clone https://github.com/automationjp/agentic-plugins.git <AP>
git -C <AP> checkout 64d09501f75d0cd734a6e63e6ea9089474416181
node tools/build-arms.mjs <AP>
node <AP>/scripts/java-evidence-delta-eval.mjs plan <AP>/plugins/java-implementation/evals/implementation-deltas/cases.json settings/stage1-compare1-A-vs-E.json > plans/stage1-compare1-A-vs-E.plan.json
```

## 回答の実行（Claude Code）

```sh
node tools/run-answers.mjs --plan plans/stage1-compare1-A-vs-E.plan.json --settings settings/stage1-compare1-A-vs-E.json --selection settings/stage1-selection.json
```

構成をリポジトリ外（`%TEMP%/jeval-claude-code`）へ複製し、manifest と照合してから、packet ごとに空の作業ディレクトリと新しいセッションで `claude -p` を実行します。結果は `runs/claude-code/<比較>/` に1件ずつ保存し、既にある件は飛ばします。`--dry-run` で実行するコマンドだけを表示し、`--case ID` や `--limit N` で件数を絞れます。認証エラーが出たら停止します。

## 実行の原則

- 回答セッションは、このリポジトリの外に作った空の作業ディレクトリで実行し、構成のプラグインもリポジトリ外へ複製してから `--plugin-dir` で渡す。`plans/`、`settings/`、課題定義を回答セッションから読める場所に置かない。
- 回答モデルに渡すのは packet の `prompt` だけ。
- 指示ファイル（このREADME、CLAUDE.md、AGENTS.md）は評価の運用手順に限る。
- 認証情報、個人情報、案件固有の情報を記録に含めない。
