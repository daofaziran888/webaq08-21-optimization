# 公报编辑管理台

编辑政务公报，管理栏目编排、审签流程与发布登记，保存后可追溯发布历史。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 公报文稿 | `article` | 公报文稿 | 文稿标题、发文单位、公报编号 |
| 栏目划分 | `column` | 栏目划分 | 栏目名称、刊登类别、审批人 |
| 审签记录 | `approval` | 审签记录 | 文稿编号、签发人、签发日期 |
| 校对记录 | `proofing` | 校对记录 | 文稿编号、校对人、校对意见 |
| 发布登记 | `publish` | 发布登记 | 公报编号、发布日期、发布渠道 |
| 归档管理 | `archive` | 归档管理 | 归档日期、保存份数、档案位置 |
| 撤回更正 | `retract` | 撤回更正 | 撤回理由、更正事项、更正日期 |
| 附件清单 | `annex` | 附件清单 | 附件名称、附件形式、附件页码 |
| 引用登记 | `reference` | 引用登记 | 引用文号、被引用公报、引用条款 |
| 分发记录 | `distribution` | 分发记录 | 公报编号、接收单位、分发日期 |
| 格式审查 | `format` | 格式审查 | 格式项目、审查结论、审查人 |
| 索引目录 | `index` | 索引目录 | 公报年度、期号、收录条目 |
| 编务通知 | `notice` | 编务通知 | 通知标题、通知对象、完成时限 |
| 刊期排期 | `schedule` | 刊期排期 | 预计出版日、截稿日期、主编姓名 |
| 印鉴使用 | `seal` | 印鉴使用 | 印鉴类型、用印日期、用印事由 |
| 编务交接 | `handover` | 编务交接 | 交出编辑、接手编辑、交接文稿 |
| 编务月报 | `monthly` | 编务月报 | 统计月份、刊发数量、退稿率 |
| 质量检查 | `audit` | 质量检查 | 检查项目、检查结论、检查日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `gazette-edit-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 索引目录（`index`）专项能力

- **虚拟滚动表格**：`frontend/src/components/VirtualTable.vue` 只渲染视口内的行，
  支撑上万条长短混排记录的平滑滚动；动态行高按真实测量缓存，视口宽度变化时锚定末行，
  键盘焦点所在行始终保留在 DOM 中。
- **按期号排序**：同一「公报年度」筛选下，列表与导出清单均按期号数值升序，正反浏览顺序一致。
- **空项与工作流**：收录条目允许留空。空的「待审读」记录可直接送审，或由复核员
  「交回补录」给指定编目员；编目员可「补录并送审」（一并送审）或「确认补录」
  （进入「待复核送审」，由原复核员「复核送审」）。
- **补录台账与同号隔离**：补录事项持久化在
  `gazette-edit-desk:index-supplements`，补录只提交到交回时绑定的原事项；
  同年度同期号的另一份登记不受影响，原页年度/期号变化时按「原页冲突」拒绝写入。
- **导出清单**：导出按「已查询」条件生成，未点查询的输入不进入文件；索引清单额外含
  收录情况、待办说明、补录正文、实际送审人四列。「暂缓交付」把生成时的清单存为快照
  （`gazette-edit-desk:export-snapshots`），之后的数据变化不影响旧文件，交付时下载固定内容。
- **跨窗口**：条目与补录/快照通过 `localStorage` 的 `storage` 事件在标签页间同步；
  当前操作员署名是每窗口独立的内存态，互不覆盖。

## 端到端验证（`e2e/`）

`e2e/` 下的脚本基于 Playwright（系统 Chromium）对两个生产构建做对比验证，
需先用 `npm run build` 构建并用 `e2e/server.mjs` 分别托管基线与优化版：

- `perf.mjs`：同数据、同滚轮节奏下比较帧间隔第 95 百分位数中位数。
- `shift.mjs`：900→780 CSS 像素缩窄视口时同一行的位置变化。
- `keyboard.mjs`：末期空项的键盘可达性与焦点保持。
- `workflow.mjs`：双窗口的送审、交回补录两条路径、暂缓交付与同号隔离。

