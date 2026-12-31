# 音乐评分与发行曲目编辑

日期：2026-10-19。Art Library UI 重构第二批。

## 当前评分

- 日常 `review` 仅用于整张／根 Recording；Work、Track、子录音和标记为 `recording_form=compilation` 的录音不单独评分。
- 摇滚／流行沿用专辑 Work 与歌曲 Work 的身份，专辑评分由完整专辑 Recording 承载；歌曲的子录音不重复评分。
- Release 不再拥有新的日常评分。其 `rating` 为 null，`recording_ratings` 按明确发行／音轨录音关联归并到活跃的根 Recording，并按 Recording ID 去重；不取平均值、不复制评分、不凭标题匹配。
- 发行列表只有一份对应录音时可直接展示该录音评分。多份录音的评分放在可展开区域；标记为精选辑的发行默认折叠，不在每条曲目上铺设评分。
- `recording_form` 与 `release_form` 可选 `""`（未指定）、`album`、`compilation`。未指定的资料不按名称或曲目数猜测为精选辑；经典音乐多作品节目不因此被标为精选辑。
- Release 的旧评分、原评分体系、日期、评论与来源继续保留在 `reviews`／`legacy_rating`／`legacy_rating_scale` 及历史导出中。界面的历史发行评价只读；明确的历史导入、补录、删除仍通过原服务执行，不把旧发行分数转给某份录音。
- 评分排序和评分区间、未评分筛选只作用于可评分的 Recording。Release 的旧分数不进入当前评分筛选。

## 发行编辑器

在“编辑资料 → 已有曲目”中逐项编辑、增加、移除 Track，可维护碟号、曲序、名称、时长以及具体作品／录音／演出关联。原有追加曲目文本入口继续可用。

曲目操作即时保存，父发行尚未保存的资料草稿保留。每次曲目修改推进所属 Release 的修订；父表单刷新修订后再保存资料。Track 编辑支持 `release_revision` 锁定父发行版本，防止过期草稿越过并发修改。

```json
{"action":"track-remove","payload":{
  "id":"<Release UUID>","revision":8,
  "object_ids":["<Track UUID>"],
  "source_revisions":{"<Track UUID>":3},
  "confirm":true,"reason":"纠正发行节目"
}}
```

`track-remove` 是明确的节目移除：保留原 Track ID、具体关联、资料、聆听和历史，通过归档退出有效节目。它不删除相应 Work 或 Recording。曲序位置随之释放，可以创建新 Track 作为替代；新对象使用新 ID。

批量移除先验证全部对象的归属、scope 和修订，再同事务提交；任一对象不符则整体回滚。移除后的 Track 不参与评分投影、作品范围、发行反查或人员聚合。旧位置已被占用时，恢复请求返回曲序冲突，避免两条有效音轨占用同一位置。

## 实现与验收

- 增量迁移：`0036_music_track_positions`。Track 的 `active` 状态由对象归档状态同步；唯一位置约束只覆盖活跃音轨，旧曲序原值保留。
- 查询索引：`0037_music_track_lookup` 保留独立的完整发行曲目索引，支持没有 `active` 条件的读取与旧客户端；活跃位置唯一索引不能替代这一用途。
- 新读取投影：`domains/music_ratings.py`，按当前分页中的 Release ID 批量查询录音评分及合并历史。
- 新移除动作：`domains/music_track_editor.py`，Web 与 MCP gateway 复用 `MusicService` 权限与事务。
- 服务测试：`tests/test_music_recording_reviews_tracks.py`；原有相关测试按新的当前／历史评分合同更新。
- 浏览器验收：`scripts/test_ui_music_review_tracks.cjs`，仅接受专用合成 `_test` 数据库会话。验证评分去重、旧评价只读、曲目增改移除、曲序复用、父资料草稿保留及经典音乐多录音显示。

正式上线和最终测试结果记入 UI 重构分批清单。
