# Flight Schedule Explorer

把航班时刻、逐日派机和航线图打包成一个可离线打开的 HTML 文件。适合模拟飞行玩家查班、选航线，或按同一架飞机的连续任务模拟一天的飞行。

A Chinese-language, offline timetable explorer for flight simulation. Build a single HTML file with Python and open it in a browser. The included generator creates fictional airports, rotations and map outlines.

## 运行演示

需要 Python 3.11 或更高版本。构建只用标准库，无需下载时刻表或启动服务器。

```sh
python3 build.py
```

在浏览器中打开 `dist/index.html`。示例包含 6 个虚构机场、11 架飞机和 54 个单向班号。生成的时刻表覆盖当前周及前后各两周。日期超出范围时，可重新生成或在页面选择示例日。

| 想试的功能 | 操作 |
| --- | --- |
| 同机接续 | 查 `DM101`，打开详情，点后序 `DM102`，再点左上角返回 |
| 经停与时差 | 查 `DM301`，对照经停时刻与两地时间 |
| 航线图 | 切换到航线图，搜 `QAA`，从机场依次进入航线和班次 |
| 随机选飞 | 默认从北京时间一小时后起，在随后一小时内抽取一段。可以指定时长、机型、出发地和目的地 |
| 单日排班 | 选云湾、32N、6 段、当日返场，按 DM101 至 DM106 跟飞。可逐段勾选完成并导出日历 |

直接打开 `index.html#map`、`index.html#random` 或 `index.html#crew` 可进入对应视图。查询结果可导出 CSV，选飞和排班可导出 ICS。浏览器允许时，班表条件和勾选进度会保存在当前标签页的 sessionStorage 中。

## 接入自己的时刻表

```sh
python3 build.py --date 2030-01-01 -o dist/fixed.html
python3 build.py --data my-schedule.json -o dist/custom.html
```

第一条命令以指定日期生成演示日历。第二条命令使用你提供的 JSON。参考 [数据格式与示例](FORMAT.md) 及 [演示生成器](demo.py)。可先将生成器输出保存为 JSON 再逐步替换。

```sh
python3 -c 'import json, demo; print(json.dumps(demo.make_data(), ensure_ascii=False))' > my-schedule.json
```

仅导入可信且有权使用的数据。构建器检查部分格式和引用关系，数据会完整写入 HTML。分享文件前请核对其中的航线、机号和其他字段。提交规则默认排除导入文件和构建产物。

## 排班边界

仅供模拟飞行，不能用作实际运行、放行或合规判断。时间按北京时间计算，假设两名驾驶员已充分休息、此前累计为零。已知的累计值和休息情况可在表单中填写。引擎按同一架飞机的连续航段寻找组合，按起飞前 60 分钟报到、末段到达后 30 分钟签退、单次过站不超过 180 分钟模拟。过站计入飞行值勤期。

时限的参考依据和适用范围见界面的“排班规则与计算口径”。系统无法验证机组资质、机场要求、历史记录、实际延误或航司手册。数据提供者须自行标明需要排除的机场。

## 开发与测试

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
```

## 许可

[MIT](LICENSE)
