# 計画の要約と段階0の記録（Claude Code 回答 → Codex 採点）

計画の正本は Google ドキュメント「java-implementation スキル 実モデル評価計画（Claude Code・Codex 相互採点）」（2026-12-11）。ここには、このリポジトリが受け持つ範囲と、段階0で確認した事実、未決事項だけを記録する。

## このリポジトリの範囲

| 段階 | 内容 | 回答セッション（Claude Code） | 採点セッション（Codex） |
| --- | --- | --- | --- |
| 段階1 試行 | 12件 × 反復1 × 比較2組 × 構成2 | 48 | 48 |
| 段階2 本実行 | 48件 × 反復3 × 比較2組 × 構成2 | 576 | 576 |
| 段階3 起動評価 | 構成Dで36件 | 36 | 36 |

比較1は構成A（baseline）対 構成E（candidate）、比較2は構成E（baseline）対 構成D（candidate）。2組は別セッションで実行し、証跡を使い回さない。

## 段階0で確認した事実（2026-12-11）

### 構成の作成

- 固定revision `64d0950` から `tools/build-arms.mjs` で A/D/E を作成した。tree_sha256 は A `1e599a67…`、D `a147e8f0…`、E `c89e2e51…`（全桁は `arms/*.manifest.json`）。
- D・E とも `evals/` を除いた。`evals/implementation-deltas/cases.json` が採点基準（required/forbidden）を含むため。
- E は SKILL.md を `tools/arm-e/SKILL.md` に差し替え、CLI・Ontology関連（`references/modules/`、`references/*.json`、`cli.md`、`context.md`、`module-index.md`、`rule-index.md`、`technology-knowledge.md`、`evidence-ledger.md`、`java-cli/`、CLI用の assets 4件）を除いた。
- E に残した `architecture.md`、`contracts.md`、`build-verification.md` には、`ontology.json` や `java-cli/` を指す記述が残っている（計画は SKILL.md の参照のみ削る方針のため）。プラグイン直下の README.md と CHANGELOG.md も D と同じものを残した。

### 実行計画

- `plans/` に4本（段階1・段階2 × 比較1・比較2）を生成した。task_set は `sha256:b27ac4fd…`（cases.json 全体）。
- 既存スクリプトの plan は全48件を対象にするため、段階1は反復1の計画を全48件で作り、選んだ12件以外を unrun のまま残す。これで既存の score / audit をそのまま使える。
- 既存の集計器（compare-skill-evals.mjs）が出すトークン・時間は平均値。計画にある中央値は別途計算する。

### Claude Code（回答ホスト）

- `claude -p --setting-sources project --strict-mcp-config --plugin-dir <構成D> --tools Read,Glob,Grep,Skill` で、スキル `java-implementation:java-implementation` が発見された。利用者のスキル（~/.claude/skills）とMCPは読み込まれなかった。
- 同梱スキル（deep-research、dataviz、claude-api など）と builtin の plugin-authoring は残る。全構成で共通なので比較には影響しないが、記録しておく。
- `--bare` は API キー認証専用のため使えない（この環境は OAuth）。
- **CLI の認証が切れていて（`claude auth status` が loggedIn: false）、回答の実行は未確認。** 1課題での起動確認は再ログイン後に行う。

### Codex（採点ホスト）

- `codex exec --ignore-user-config --ignore-rules --ephemeral -s read-only` で実行できた（codex-cli 0.163.0）。
- ただし `--ignore-user-config` でも `~/.codex/AGENTS.md` と導入済みプラグインのスキル（pages、sites、work-pets など）が読み込まれた。採点を隔離するには、空の専用 CODEX_HOME を用意し、そこで利用者自身が `codex login` する必要がある。
- `--ignore-user-config` では config.toml のモデル指定も外れるため、`-m` と推論設定を明示する。

## 未決事項

1. Claude Code CLI の再ログイン（利用者が実行）。
2. 採点用の専用 CODEX_HOME の場所と、そこでのログイン（利用者が実行）。
3. 回答モデルと推論設定。設定案は Claude Opus 5.5（`claude-opus-5-5`）、effort=high。
4. 採点モデルと推論設定。設定案は gpt-6.2-astra（現在の config.toml の値）、reasoning=high。
5. 反復数（設定案は計画どおり3）。
6. 段階1の12件。案は `settings/stage1-selection.json`。
7. 構成Eの切り出し範囲（上記の残存参照を含めて妥当か）。
8. 判定基準の数値（計画の提案値のまま確定するか）。
9. 回答時のツール制限。案は Read/Glob/Grep/Skill のみ（Bash・Web・MCP なし）。スキルなしの構成Aでも同じツールを与える。
