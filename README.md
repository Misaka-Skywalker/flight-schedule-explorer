# Flight Schedule Explorer

**简体中文** · [English](README.en.md)

查航班时刻、逐日派机和航线图，或按同一架飞机的连续任务模拟一天的飞行。可以打包成单个离线 HTML 文件，也可以[直连 SQLite、MySQL 或 PostgreSQL](SQL.md)，让查询页随数据库更新。

## 运行演示

需要 Python 3.11 或更高版本。构建只用标准库，无需下载时刻表或启动服务器。

```sh
python3 build.py
```

在浏览器中打开 `dist/index.html`。同一个文件提供简体中文和英文界面，默认显示中文。点击页首的 **English** 或 **中文** 切换语言，也可用 `index.html?lang=en` 或 `index.html?lang=zh` 直接打开指定版本。

示例包含 6 个虚构机场、14 架飞机和 60 个单向班号。生成的时刻表覆盖当前周及前后各两周。日期超出范围时，可重新生成或在页面选择示例日。

| 想试的功能 | 操作 |
| --- | --- |
| 同机接续 | 查 `DM101`，打开详情，点后序 `DM102`，再点左上角返回 |
| 分段派机 | 查 `DM401`（任选一天）：配对返程 `DM402` 由另一架飞机执行，当前飞机的后序是 `DM404` |
| 经停与时差 | 查 `DM301`，对照经停时刻与两地时间 |
| 航线图 | 切换到航线图，搜 `QAA`，从机场依次进入航线和班次 |
| 随机选飞 | 默认从北京时间一小时后起，在随后一小时内抽取一段。可以指定时长、机型、出发地和目的地 |
| 单日排班 | 选云湾、32N、6 段、当日返场，按 DM101 至 DM106 跟飞。可逐段勾选完成并导出日历 |

直接打开 `index.html#map`、`index.html#random` 或 `index.html#crew` 可进入对应视图。查询结果可导出 CSV，选飞和排班可导出 ICS。浏览器允许时，班表条件和勾选进度会保存在当前标签页的 sessionStorage 中。

## 机队规划

打开 `index.html#fleet`，按机型代码查看时刻表中的单机数。直接填写规划架数，或从 Excel 复制一列数字，粘贴到首个目标格。回车或上下键换行，Esc 恢复当前格。差额为规划数减去时刻表中的架数。可按机型筛选并复制可见行。

联网版将规划写入独立的 SQLite 数据库。SQLite 时刻表默认使用同目录下的 `原文件名.fleet.sqlite`，服务器数据源默认使用当前目录的 `fleet.sqlite`。可用 `--plan-db` 为不同数据源指定各自的可写文件。规划页按 `--refresh` 自动检查变化，未保存时提示冲突。时刻表连接仍然只读。

直接打开离线 HTML 时，「保存规划」会把所有机型的目标保存在当前浏览器的 localStorage 中，按页面路径、航司和机号前缀区分。离线文件的存储支持取决于浏览器。离线规划不会写回时刻表或数据库，也不会随 HTML 一起分享。清理浏览器数据前请先复制表格。

## 接入自己的时刻表

```sh
python3 build.py --date 2030-01-01 -o dist/fixed.html
python3 build.py --data my-schedule.json -o dist/custom.html
```

第一条命令以指定日期生成演示日历。第二条命令使用你提供的 JSON。参考 [数据格式与示例](FORMAT.md) 及 [演示生成器](demo.py)。可先将生成器输出保存为 JSON 再逐步替换。

```sh
python3 -c 'import json, demo; print(json.dumps(demo.make_data(), ensure_ascii=False))' > my-schedule.json
```

也可以生成 SQLite 示例库，再从数据库构建离线页面。

```sh
python3 schedule_db.py demo.sqlite
python3 build.py --db demo.sqlite
```

仅导入可信且有权使用的数据。构建器检查部分格式和引用关系，数据会完整写入 HTML。分享文件前请核对其中的航线、机号和其他字段。提交规则默认排除导入文件和构建产物。

## 直连数据库

如果时刻表经常调整，启动本地服务后，无须反复构建 HTML。使用上面的 SQLite 示例库即可试用。

```sh
python3 live.py --db demo.sqlite
```

使用 MySQL 或 PostgreSQL 时，先按[数据库接入指南](SQL.md)安装驱动、准备数据，并将只读账户的连接地址设为环境变量 `SCHEDULE_DATABASE_URL`，再运行以下命令。

```sh
python3 live.py --server
```

打开 [本地查询页](http://127.0.0.1:8765/)。刷新页面即可读取最新已提交的数据。标签页可见时默认每 60 秒检查一次更新。查询页空闲时自动应用更新，查看详情、随机选飞或排班时由你决定何时应用。

## 排班边界

仅供模拟飞行，不能用作实际运行、放行或合规判断。时间按北京时间计算，假设两名驾驶员已充分休息、此前累计为零。已知的累计值和休息情况可在表单中填写。引擎按同一架飞机的连续航段寻找组合，按起飞前 60 分钟报到、末段到达后 30 分钟签退、单次过站不超过 180 分钟模拟。过站计入飞行值勤期。

时限的参考依据和适用范围见界面的“排班规则与计算口径”。系统无法验证机组资质、机场要求、历史记录、实际延误或航司手册。数据提供者须自行标明需要排除的机场。

## 开发与测试

- 静态文案在 HTML 中写作 `{{中文|English}}`，动态文案在 JavaScript 中写作 `tr(中文, 英文)`。语言选择和切换逻辑见 [language.js](ui/language.js)。
- [ui/ui.html](ui/ui.html) 包含主查询、逐日索引、前后序和导出。航线图在 `ui/atlas.*`。
- 随机抽选和排班算法分别在 [sim_flights.js](ui/sim_flights.js) 和 [sim_crew.js](ui/sim_crew.js)。交互和样式在 `ui/sim.js`、`ui/sim.html`、`ui/sim.css`。
- 修改模板后再次运行构建命令。演示数据和构建测试使用 Python，页面逻辑测试使用 Node.js 20 或更高版本。

```sh
python3 -m unittest discover -s tests
python3 build.py
node tests/check.cjs
```

可选的浏览器测试使用 Playwright 和 Chromium。该测试断网打开演示页面，覆盖桌面与手机布局、前后序、地图、选飞、排班、恢复进度和导出。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/browser.cjs
node tests/language.cjs
node tests/live.cjs
```

## 许可

[MIT](LICENSE)
