# 基金宝 · 全市场多资产定投与估值助手 (v3)

参考「基金宝 / 养基宝」模式打造的全市场多资产基金定投记录与实时估值工具，采用 **Soft Tactile Minimalism 暖白极简触感 UI + Framer Motion 弹簧微交互**（支持 PWA 与 Android APK）。

## 直接下载安装包

- **v3.0 全市场多资产 Android APK（约 5.0 MB，Android 7.0+，Debug 签名）**：  
  [点击直接下载 fund-bao-v3-debug.apk](https://github.com/yuwgsyduv-max/nasdaq-bao/raw/main/releases/fund-bao-v3-debug.apk)
- **v3.0 完整源码包（约 873 KB，含 `dist/`）**：  
  [点击下载 fund-bao-v3-source.zip](https://github.com/yuwgsyduv-max/nasdaq-bao/raw/main/releases/fund-bao-v3-source.zip)
- *(历史版本保留：`releases/nasdaq-bao-v2-debug.apk`)*

## v3.0 升级亮点
1. **通用多资产数据模型（`marketType`）**：
   - 完整支持 `qdii_us`（美股/QDII）、`a_share`（A股）、`hk`（港股）、`gold`（黄金）、`bond`（债券）。
   - 按市场区分交易确认规则：**A股 / 黄金 / 债券默认 T 日确认**，**美股 QDII / 港股默认 T+1 日确认**，并在持仓卡片、详情抽屉与流水里清晰标注净值日期。
   - 支持 v2 → v3 Zustand `persist` 自动迁移。
2. **重构「行情页」**：
   - 顶部支持切换 `全部` / `美股/QDII` / `A股` / `港股` / `黄金/债券`，展示对应核心指数（SPX、NDX、USD/CNH、沪深300、创业板指、上证指数、恒生科技、恒生指数、上海金、中债国债）及回撤温度计。
   - 对接**东方财富基金搜索接口**（离线/CORS 时无缝回退至本地多资产基金库），支持添加任意基金到自选并查看单位净值、净值日期、日涨跌幅。
   - 基金详情抽屉折线图适配任意自选或持仓基金，持仓基金保留**历史买入点标记 + 持仓平均成本虚线**。
3. **多资产占比与全量 OCR JSON 数组识别**：
   - 资产页新增按 `marketType` 分组的分段占比进度条与可点击筛选图例。
   - 升级 OCR 截图识别 Prompt（`src/services/ocrService.ts`），强制识别图片中的**全部基金**并输出标准 JSON 数组（`fund_code`, `fund_name`, `hold_amount`, `hold_profit`），自动匹配代码和市场类型，支持批量核对入库及直接粘贴 JSON 数组解析。

## 本地运行与构建
```bash
npm install
npm run dev      # 开发模式
npm run build    # TypeScript 校验 + Vite 构建
npx cap sync android
cd android && ./gradlew assembleDebug
```
