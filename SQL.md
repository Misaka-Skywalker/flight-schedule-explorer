# 连接时刻数据库

[English](SQL.en.md) · [数据格式](FORMAT.md) · [首页](README.md)

在项目根目录使用 Python 3.11 或更高版本。需要跟随数据库更新时，用 `live.py` 启动本地服务。需要带走一份固定时刻表时，用 `build.py` 创建离线文件。两种方式都把完整时刻表交给浏览器，包括扩展 JSON 字段。只提供获准分发的数据，不要提交数据库、连接凭据或内部页面。

## SQLite

SQLite 只需 Python 标准库。已有符合 [SQLite 建表脚本](schema.sql) 的数据库时，跳过第一条命令，并将 `demo.sqlite` 换成你的文件路径。

```sh
python3 schedule_db.py demo.sqlite
python3 live.py --db demo.sqlite
```

打开 [本地查询页](http://127.0.0.1:8765/)。第一条命令生成相对今天的虚构航季，传入 `--date 2030-01-01` 可以固定参考日期。生成器会拒绝覆盖已有文件。已有可信 JSON 时，可以用 `python3 schedule_db.py my-season.sqlite --data my-schedule.json` 创建新库。

如需离线文件，执行以下命令并打开 `dist/index.html`。SQLite 读取使用 `mode=ro` 和 `query_only`。离线文件保留构建时的快照，需要更新这份文件时再执行一次构建命令。

```sh
python3 build.py --db demo.sqlite -o dist/index.html
```

## MySQL 与 PostgreSQL

### 1. 安装驱动并配置连接

用 `python3 -m pip install -r requirements-live.txt` 安装两种驱动，或选用下表的一条安装命令。

| 数据库 | 驱动安装命令 | `SCHEDULE_DATABASE_URL` 格式 |
| --- | --- | --- |
| MySQL 8.0.16 或更高版本 | `python3 -m pip install 'PyMySQL[rsa]>=1.2.4,<2'` | `mysql://USER:PASSWORD@HOST:3306/DB` |
| PostgreSQL | `python3 -m pip install 'psycopg[binary]>=3.2,<4'` | `postgresql://USER:PASSWORD@HOST:5432/DB` |

通过密钥管理器或进程环境设置 `SCHEDULE_DATABASE_URL`。表中大写部分是占位符。用户名和密码中的特殊字符需按 URL 规则进行百分号编码，例如 `@` 写作 `%40`。连接地址不接受查询参数或片段。请勿把真实连接地址写入命令行参数、网页地址、源码或日志。

连接远程主机时默认使用 TLS，并验证证书和主机名。远程 PostgreSQL 连接需要 libpq 16 或更高版本。连接 `localhost`、`127.0.0.1` 或 `::1` 时默认不使用 TLS。使用私有 CA 时，将环境变量 `SCHEDULE_CA_FILE` 设为 CA 证书文件的路径。设置后本地数据库连接也会强制使用 TLS。

### 2. 准备数据

已有符合下方映射的库或视图时可直接进入第 3 步。新建数据库时，在空库中用数据库客户端执行一次 [MySQL 建表脚本](schema.mysql.sql) 或 [PostgreSQL 建表脚本](schema.postgresql.sql)。脚本建立 12 张业务表和一张 `schedule_schema` 版本表，版本表中仅有一条 `version=1` 记录。

使用独立的初始化账户，允许它读取这些表并向业务表插入数据。将 `SCHEDULE_DATABASE_URL` 设为该账户的连接地址。按来源**只选一条**命令执行。

| 数据来源 | 初始化命令 |
| --- | --- |
| 虚构航季 | `python3 remote_db.py --demo` |
| 本项目的 SQLite 库 | `python3 remote_db.py --db demo.sqlite` |
| [指定格式的 JSON](FORMAT.md) | `python3 remote_db.py --data schedule.json` |

初始化命令仅向空业务表写入数据，不建表、不更新已有记录。后续调时、增班或派机由原有业务系统维护，建议在同一事务中提交相关变更。

### 3. 启动只读服务

**先将 `SCHEDULE_DATABASE_URL` 切换到只读账户**，仅授予查询这些表或视图所需的权限。启动服务后打开 [本地查询页](http://127.0.0.1:8765/)。

```sh
python3 live.py --server
```

Python 服务在一个只读事务中读取一致的时刻快照，数据库连接凭据留在服务端。浏览器访问本地服务即可。

## 更新方式

打开或刷新页面会读取最新已提交的完整时刻表。标签页可见时，页面默认每 60 秒检查一次。数据版本标记 `ETag` 变化后，空闲的查询页会自动更新。查看航班详情、随机选飞或排班时，页面会提示有新数据，等你点击后再应用，避免打断当前操作。

两种启动方式都支持 `--port` 指定本地端口（默认 8765），以及 `--refresh` 指定检查间隔（整数秒，最少 5 秒）。例如，`python3 live.py --server --port 8780 --refresh 30` 会在 [端口 8780](http://127.0.0.1:8780/) 提供查询，每 30 秒检查一次。按 Ctrl+C 停止服务。

## 如何映射现有数据

每个库对应一个航季。原系统表名或字段不同时，可在独立的库或模式中建立与相应建表脚本同名的只读视图，映射下表的列名、类型和含义。MySQL 和 PostgreSQL 还须提供 `schedule_schema` 版本表或同名视图。已有数据的视图无需运行初始化命令。

| 表 | 字段和约定 |
| --- | --- |
| `season` | 固定一条记录，`id=1`。填写航司前缀、机号前缀、日期原点和标准周周一。日期使用 YYYY-MM-DD |
| `airports`、`country_names` | 机场三字码、中英文简称及全名、经纬度。仅国内机场填 `icao`。基地和高高原机场分别用 `base_order`、`high_order` 标记顺序，从 0 开始，其他机场留 NULL。地区英文名以中文名关联 |
| `routes`、`operations` | 每个往返一行，使用相同的 `route_id`。班号对如 `DM101/102`。外站过站、最低过站和余量单位均为分钟 |
| `flights`、`legs` | 每组往返两个单向班号。去程 `inbound=0`，返程为 1。全程时长为四位文本 HHMM。每次起降各一段，按 `seq` 升序连接 |
| `variants`、`leg_times` | 每个时刻版本、每个航段一行时刻。当地和北京两组时钟均以全程始发站当地出发日为基准。次日写 `01:00+1`，前一日写 `23:55-1` |
| `service_days` | 同一班号、同一当地出发日只允许一个时刻版本。`local_day` 是相对于 `epoch` 的整数天数 |
| `airframes`、`assignments` | 机号和机型按单机登记。任务按每架飞机实际执行顺序编号。派机日 `base_day = local_day + base_offset`。任务后的最低过站和至下次任务的实际间隔单位为分钟，最后一次间隔可为 NULL |

`route_id` 按升序转换为页面航线下标，`assignments` 同步映射。使用嵌套航段时，`calendar_json.bridges` 中的下标须对应排序后的零基位置。分段派机的 `splitReturns`、`stations`、`providers` 也保存在 `calendar_json` 中，不写入 `assignments`；其中的航线下标和派机日按上述映射填写。扩展 JSON 列保留其他数据，例如何时启用新机场、地图轮廓、联运信息和标准周轮转。不要将整份时刻表塞入这些列。

可用以下查询核对一条跨日返程。示例的 DM306 当地出发日比派机日晚一天。

```sql
SELECT d.flight, d.local_day, d.local_day + v.base_offset AS base_day,
       t.dep_local, t.dep_beijing
FROM service_days AS d
JOIN variants AS v USING (flight, variant)
JOIN leg_times AS t USING (flight, variant)
WHERE d.flight = 'DM306' AND t.seq = 0
ORDER BY d.local_day;
```

SQLite 的 Python 接口为 `schedule_db.create_database(path, data)` 和 `schedule_db.load_data(path)`。加载时检查结构版本、外键、航段连续性、时刻数量、派机日和通用格式。航线可行性、时差和机组资质仍需数据提供方核实。
