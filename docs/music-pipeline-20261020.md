# 音乐整理流水线（2026-10-20）

本轮整理把“抓取”和“写库”拆成两条独立链路：一个本地网关统一限速，一个收割机预先抓数据，agent 只做本地匹配和写入。AGENTS.md 只保留硬规则，细节以本文为准；运行态以网关接口返回为准。

## 一、组件

| 组件 | 位置 | 作用 |
|---|---|---|
| 网关 | `scripts/mb_gateway.py`，`127.0.0.1:8765` | 全局限速、SQLite 缓存、503 冷却、暂停/收割开关 |
| 钩子 | `.local/mb-gateway/pyhook/sitecustomize.py` | 把 `musicbrainz.org/ws/2` 透明重写到网关，脚本无需改动 |
| 收割机 | `scripts/mb_harvest.py` | 单进程顺序预取 24 个作曲家，写 manifest |
| 批处理 | `scripts/batch_pipeline.py` | `resolve` 解析、`apply` 把 manifest 写进数据库 |
| 清单 | `.local/batch/<slug>/manifest.jsonl` | 一行一张发行；`unresolved.jsonl` 是未命中 |

## 二、运行前环境

```powershell
cd "D:\Shir OS"
$env:PYTHONPATH = "D:\Shir OS\.local\mb-gateway\pyhook;D:\Shir OS\src"
$env:MB_LOCAL_DELAY = "0"
```

不设置钩子的话脚本会直连 MB，绕过限速——禁止。

## 三、网关接口

| 接口 | 说明 |
|---|---|
| `/_health` | 存活与当前速率 |
| `/_stats` | hits/misses/upstream/errors/paused/throttled/cache_entries |
| `/_rate?value=0.5` | 热调速，0.1–5.0 |
| `/_pause?seconds=900` | 暂停上游，返回即时 503（客户端快速失败，不占队列） |
| `/_resume` | 解除暂停 |
| `/_harvest?on=1` / `?on=0` | 收割优先模式：带 `X-MB-Priority: 1` 的请求放行，其余立即 503 |

`harvest_mode` 开启时普通抓取一定失败，这是设计行为，不是故障。

## 四、收割机

```powershell
$env:MB_PRIORITY = "1"   # 只在 harvest_mode 下需要
.\.venv\Scripts\python.exe scripts\mb_harvest.py --limit 60
.\.venv\Scripts\python.exe scripts\mb_harvest.py --only bach,chopin --limit 20
```

- 每个作曲家最多 `--limit` 张，已写入 manifest 的自动跳过（断点续跑）
- 日志：`.local/mb-harvest/harvest.log`
- 每张最多 2 个 MB 请求（1 搜索 + 1 lookup），失败转 Apple Music
- 频率由网关决定，收割机自身不 sleep

## 五、manifest 与分档

一行示例：

```json
{"release_id":"...","title":"A Chopin Recital","source":"musicbrainz","confidence":0.93,
 "tier":"auto","tracks":[{"disc":1,"position":1,"title":"Nocturne ...","duration_seconds":420,
 "recording_mbid":"...","artist_credit":"...","works":["Nocturne in B major, op. 62 no. 1"]}]}
```

| tier | 条件 | 处理 |
|---|---|---|
| `auto` | MB 来源、confidence ≥0.82、≥3 轨 | 可自动 apply |
| `review` | iTunes 来源或低置信 | 人工/agent 复核，不自动写 |
| `unresolved` | 没有可用匹配 | 只进 `unresolved.jsonl`，后续人工补 |

## 六、apply

```powershell
.\.venv\Scripts\python.exe scripts\batch_pipeline.py apply --manifest .local\batch\<slug> --tier auto --dry-run
.\.venv\Scripts\python.exe scripts\batch_pipeline.py apply --manifest .local\batch\<slug> --tier auto --apply
```

- 默认 dry-run；只处理还没有音轨的发行
- 作品匹配：先去乐章后缀，再词元重合（`Sonata for Piano no. 30` ↔ `Piano Sonata No. 30`），阈值 0.82
- 映射率低于 60% 的发行整张跳过，留给人工
- 按作品分组建 Recording，再写 track 级的 work/recording 关系与发行级关系
- 不覆盖评分、短评、封面、豆瓣字段

## 七、slug 对照

`vivaldi, bach, schubert, weber, handel, puccini-verdi, feldman-nono, tchaikovsky, stravinsky, zender, lachenmann, bartok, dvorak, sibelius, brahms, beethoven, schumann, rachmaninoff, chopin, haydn, mozart, mahler, mendelssohn, schnittke`

## 八、排障

| 现象 | 原因 | 处理 |
|---|---|---|
| 大量 503 | MB 限流或并发过高 | `/_rate?value=0.2`，减少同时抓取的进程 |
| 请求长时间不返回 | 队列超过客户端超时（正反馈） | 降并发；必要时 `/_pause` 后重启客户端 |
| `harvest-mode` 503 | 收割优先模式开启 | 不要抓取，改读 manifest；结束后 `/_harvest?on=0` |
| 客户端超时后重试风暴 | 同步等待模型 | 只保留少量并发，或把超时调到 300 秒 |
| 没有自己的 manifest | 收割机还没轮到 | 做本地工作（作品树、去重、封面），10 分钟后再查 |

## 九、原则

1. 抓取与应用分离：抓取串行、可缓存；apply 本地并行、可回滚。
2. 单入口限速：所有 MB 流量必须经过网关，方便调速和统计。
3. 缓存优先：重复查询 7ms 返回，不重复消耗配额。
4. 不伪造：找不到同一版次就留空，不用相似封面或标题硬凑。
