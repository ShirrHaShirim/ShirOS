# Music 实体合并、归档与删除（0.7.19）

Work、Recording、Release、Person、Group、Organization 使用同一套生命周期；
Track 只能在同一发行内合并。API、工作台与 MCP 复用 MusicService 的事务与权限边界。
名称、别名、条码匹配只产生候选，不自动提交合并。

## 预览与提交

拥有 `music_read` 的连接可以预览，提交仍需原有 `music_write` 权限。

```json
{"action":"merge-preview","payload":{
  "id":"<保留实体 UUID>","object_ids":["<冗余实体 UUID>"]
}}
```

通过 `music_query` 调用。返回 `preview`、`token`、`blocking`，包括实体身份、
需要迁移的数量、关系证据与冲突。检查预览后，通过 `music_mutate` 提交：

```json
{"action":"merge-commit","payload":{
  "id":"<保留实体 UUID>","object_ids":["<冗余实体 UUID>"],
  "token":"<本次预览返回的 token>","confirm":true,
  "reason":"<核对为同一实体的证据及原因>"
}}
```

提交重新校验预览绑定的修订、相关资料与关系，使用现有全局写入锁及单个数据库事务。
缺少确认、预览过期、跨范围、类型不同、身份冲突、循环或结构不合法时整笔回滚。
相同 token 重试返回 `duplicate=true`，不再生成关系或历史。
同名专辑／歌曲不可合并；录制日期、场地、作曲者、介质、版次与目录等冲突须先解决。
不得把“同作品、同人员”当作录音身份的充分证明。

互补别名、图片资料、分类及关系合入保留实体；字段分歧保留证据，预览区分阻塞与非阻塞冲突。
评分、收藏与聆听的原始行保留原 ID、原时间与原评分体系，通过合并谱系归属于保留实体，
不复制播放事件或让旧收藏状态伪装成新操作。旧实体退出有效库并保留不可变的 ID 映射、
快照及操作审计，旧链接沿映射解析到最终实体。映射及原始资料纳入完整音乐导出。

## 归档、恢复与删除

以下通过 `music_mutate` 调用；`object_ids` 可包含多个对象，`reason` 必填。

```json
{"action":"archive","payload":{
  "object_ids":["<实体 UUID>"],"confirm":true,
  "source_revisions":{"<实体 UUID>":3},"reason":"暂时退出常规音乐库"
}}
```

归档保留记录、关系及历史，常规搜索与列表不再返回对象；仍被有效对象引用时拒绝归档。
发行的归档包括其音轨。重复归档不会再次推进修订，返回 `already_archived`。
恢复普通归档使用 `unarchive`、相同 `object_ids`、`confirm=true` 和原因。

```json
{"action":"delete","payload":{
  "object_ids":["<空白冗余实体 UUID>"],"confirm":true,
  "reason":"确认无评价、收藏、聆听、个人笔记及关联的空副本"
}}
```

删除为保留审计的逻辑删除：写入 tombstone 并退出有效库；不是物理擦除历史。
存在个人资料、音源链接或外部关系时拒绝；已有资料的重复实体应先合并。
被合并或删除的 ID 不允许用 `unarchive` 恢复；需要恢复旧结构时使用经过校验的数据库备份。
事务失败自动回滚；已成功提交的合并不提供猜测式拆分。

## Save 的更新合同

现有实体使用 `id`、当前 `revision` 和 `object`。省略字段表示保留；
对合法字符串显式传 `""`、对可空值显式传 `null`、对列表传 `[]` 表示主动清空。
更新后重新校验完整对象；禁止借部分更新修改实体类型或破坏发行与录音关系。

```json
{"action":"save","payload":{
  "id":"<Work UUID>","revision":4,
  "object":{"relations":[{"object_id":"<父 Work UUID>","role":"parent_work"}]}
}}
```

此例只替换关系；`work_form`、别名、简介、图片来源、分类、Genre、私人标签等省略字段保留。
替换关系前应先读回现有关系，加入需要保留的条目。主动清空关系须显式提交 `relations:[]`。
音轨追加与既有 `track-save` 合同继续使用，不能把省略 tracks 当作删除音轨。

## 人物与团体身份

人物、团体、机构共用 identity 分类树、筛选与徽章组件。团体的大类乐团、乐队、合唱团
由所有者维护；24 种具体编制与人物乐器／声部一样，由实际 Recording／Track 演出关联派生。
乐团下含交响、室内、弦乐、管乐等；乐队下含摇滚、流行、爵士等；合唱团下含室内、儿童合唱；
室内乐组合下含弦乐四重奏、钢琴三重奏等。父级筛选汇总其所有下级，移除演出关联后派生身份更新。

0.7.19 增量 seed 保留节点 ID、资料及原有分类关联，只调整仍处于出厂位置的 19 个细类父级；
用户已改名、移动或删除的分类不按新出厂树强制还原。旧演出没有明确编制时不按团体名称猜填。
录音编辑器按同一目录分组展示全部编制，合唱团和室内乐组合自身也保留为可选编制。

## 审计与复验工具

- `scripts/audit_music_duplicates.py --output <JSON>`：只读扫描名称、别名、目录、
  发行外部编号、录音的作品与人员身份组合、父作品循环及历史端点。
- `scripts/music_list_benchmark.py`：以只读连接测量列表，响应指纹用于前后等价检查。
- `scripts/verify_music_mcp_v0719.py --database <专用_test库> --output <JSON>`：真实 stdio
  MCP 合成验收；脚本拒绝在正式库运行合成写入。
- `scripts/repair_music_v0719.py`：本次人工复核的五组固定 ID 修复计划，默认只预览；
  先在备份恢复库演练，正式提交必须显式使用 `--production --apply`，检查备份校验和、
  原资料与待清理修订，事务中处理并再次验证幂等性。它不是按名称批量删除工具。

完整数据核查结果见 [0.7.19 去重审计](v0.7.19-dedup-audit.md)，
执行数量、实测与来源分工见 [合并工作报告](v0.7.19-report.md)。
