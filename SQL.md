# 用 SQLite 构建查询页

[English](SQL.en.md) · [数据格式](FORMAT.md) · [建表脚本](schema.sql)

在项目根目录使用 Python 3.11 或更高版本。只需标准库。

```sh
python3 schedule_db.py demo.sqlite
python3 build.py --db demo.sqlite -o dist/index.html
```

打开 `dist/index.html` 查看结果。第一条命令生成相对今天的虚构航季，传入 `--date 2030-01-01` 可以固定参考日期。文件已存在时脚本会中止。已有可信 JSON 时，可改用以下命令。

```sh
python3 schedule_db.py my-season.sqlite --data my-schedule.json
python3 build.py --db my-season.sqlite -o dist/my-season.html
```

构建器以 `mode=ro` 和 `query_only` 在一个只读事务内读取数据。浏览器不直接连接数据库。更新数据库后须重新构建页面。HTML 包含完整的导入数据，包括额外 JSON 字段。请只使用获准分发的字段，不要提交实际数据库或内部页面。

## 如何映射现有数据

每个库保存一个航季，使用 [schema.sql](schema.sql) 定义的第 1 版结构。来自其他 SQLite 结构、PostgreSQL 或 MySQL 的数据可先导出为[指定 JSON 格式](FORMAT.md)再导入，或在一个**新的** SQLite 文件中执行建表脚本，再按下表写入。没有直接连接服务器的驱动。

| 表 | 字段和约定 |
| --- | --- |
| `season` | 固定一条记录，`id=1`。填写航司前缀、机号前缀、日期原点和标准周周一。日期使用 YYYY-MM-DD |
| `airports`、`country_names` | 机场三字码、中英文简称及全名、经纬度。仅国内机场填 `icao`。基地和高高原机场分别用 `base_order`、`high_order` 标记顺序，从 0 开始，其他机场留 NULL。地区英文名以中文名关联 |
| `routes`、`operations` | 每个往返一行，使用相同的 `route_id`。班号对如 `DM101/102`。外站过站、最低过站和余量单位均为分钟 |
| `flights`、`legs` | 每组往返两个单向班号。去程 `inbound=0`，返程为 1。全程时长为四位文本 HHMM。每次起降各一段，按 `seq` 升序连接 |
| `variants`、`leg_times` | 每个时刻版本、每个航段一行时刻。当地和北京两组时钟均以全程始发站当地出发日为基准。次日写 `01:00+1`，前一日写 `23:55-1` |
| `service_days` | 同一班号、同一当地出发日只允许一个时刻版本。`local_day` 是相对于 `epoch` 的整数天数 |
| `airframes`、`assignments` | 机号和机型按单机登记。任务按每架飞机实际执行顺序编号。派机日 `base_day = local_day + base_offset`。任务后的最低过站和至下次任务的实际间隔单位为分钟，最后一次间隔可为 NULL |

`route_id` 按升序转换为页面航线下标，`assignments` 同步映射。使用嵌套航段时，`calendar_json.bridges` 中的下标须对应排序后的零基位置。扩展 JSON 列保留其他数据，例如何时启用新机场、地图轮廓、联运信息和标准周轮转。不要将整份时刻表塞入这些列。

可在 SQLite 中核对一条跨日返程。示例的 DM306 当地出发日比派机日晚一天。

```sql
SELECT d.flight, d.local_day, d.local_day + v.base_offset AS base_day,
       t.dep_local, t.dep_beijing
FROM service_days AS d
JOIN variants AS v USING (flight, variant)
JOIN leg_times AS t USING (flight, variant)
WHERE d.flight = 'DM306' AND t.seq = 0
ORDER BY d.local_day;
```

Python 接口为 `schedule_db.create_database(path, data)` 和 `schedule_db.load_data(path)`。加载时检查结构版本、外键、航段连续性、时刻数量、派机日和通用格式。航线可行性、时差和机组资质仍需数据提供方核实。
