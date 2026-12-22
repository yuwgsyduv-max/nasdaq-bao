# 纳指宝 · 纳指100基金定投与实时估值助手 (v2)

一款融合 **「养基宝 / 基金宝」实用金融功能** 与 **Soft Tactile Minimalism 暖白极简触感 UI + Framer Motion 弹簧微交互** 的移动端应用（支持 PWA 与 Android APK）。

## 直接下载安装包

- **Android APK（约 4.4 MB，Android 7.0+，Debug 测试签名）**：  
  [点击直接下载 nasdaq-bao-v2-debug.apk](https://github.com/yuwgsyduv-max/nasdaq-bao/raw/main/releases/nasdaq-bao-v2-debug.apk)
- **源码压缩包（约 353 KB，含 `dist/`）**：  
  [点击下载 nasdaq-fund-tracker-v2.zip](https://github.com/yuwgsyduv-max/nasdaq-bao/raw/main/releases/nasdaq-fund-tracker-v2.zip)

> 手机安装时若系统提示「未知来源应用」或「未经应用商店审核」，允许本次安装并选择**继续安装**即可。所有数据均保存在设备本地，无真实资金交易。

## 核心亮点
- **暖白极简触感 UI**：`#F4F4F2` 暖石白基底、`#111111` 哑光曜石黑、`#C7E96E` 牛油果绿与 `#FCE89C` 奶油黄微标
- **Framer Motion 弹簧微交互**：底部毛玻璃悬浮药丸栏 + 中央 56px 纯黑圆形 `+` 键、黑白反色切换卡、**右滑确认定投滑块（完成变形牛油果绿）**、圆润步进器与粗圆弧进度仪表盘
- **四大模块**：持有汇总（含多平台账户与实时估值）、收益日历与微笑曲线、纳指回撤温度计与自选对比、定投计划打卡与计算器（补仓摊薄 / 回本涨幅 / 复利测算）
- **预置 4 个月演示数据**：覆盖支付宝、天天基金、理财通下的多只纳指100基金、每日收益历史与在途资金

## 本地开发与自行编译 APK
```bash
npm install
npm run dev      # 开发调试
npm run build    # TypeScript 校验 + Vite 构建
```

重新打包 Android APK：
```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
# 输出位置：android/app/build/outputs/apk/debug/app-debug.apk
```
