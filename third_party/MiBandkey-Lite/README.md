# MiBandkey-Lite

从「小米运动健康」（Mi Fitness / com.mi.health）的本地日志中提取小米手环/手表的 AuthKey。零权限、纯本地解析、结果不落盘。

A minimal open-source tool that extracts the AuthKey of Xiaomi bands/watches from local Mi Fitness (com.mi.health) log files. Zero permissions, fully offline parsing, nothing is persisted.

## 功能 / Features

- 选择日志文件 → 双引擎解析 → 展示结果 → 一键复制
- 精准规则引擎：`encryptKey`（旧格式）/ `deviceKey` 41 位（新格式）/ main log JSON（`detail.token`）
- 通用扫描引擎：32/64 位十六进制串兜底 + 上下文打分（auth/key/secret）
- 智能识别：多候选时最高置信度（>50）自动应用
- 型号映射：日志中的 model code → 设备名（小米手环 7/8/9 系列、手表 S3/S4 等）
- 解析在 TaskPool 子线程执行，界面不卡顿

## 使用步骤 / How to use

1. 前提：手机上的小米运动健康已连接过你的手环/手表
2. 打开应用，点击「选择日志并解析」
3. 在文件管理器中进入：`我的手机 → 兼容应用数据 → Android → data → com.mi.health → files → log`
   （On the device: `Internal storage → Android → data → com.mi.health → files → log`）
4. 全选日志文件（优先最新的 `XiaomiFit.main.log` 及 `.bak` 备份），点击「完成」
5. 复制提取到的 AuthKey

## 构建 / Build

```bash
# 1) 生成调试签名（首次）
devecocli auth login
devecocli signature generate --product default

# 2) 构建
devecocli build

# 3) 安装运行（设备已连接）
devecocli run
```

或使用 DevEco Studio 打开工程：`File → Project Structure → Signing Configs` 勾选自动签名后直接运行。

## 声明 / Disclaimer

- 本工具仅用于提取**用户自己设备**的密钥，请勿用于他人设备或任何侵权用途
- 解析全部在本机完成，不联网、不上传任何数据、不保存历史
- 仅供学习交流，AuthKey 提取原理基于小米运动健康日志格式的社区逆向研究

## License

本项目基于 [LGPL-3.0](./LICENSE) 协议开源。
LGPL-3.0 以 [GPL-3.0](./COPYING) 条款为基础并附加补充条款，GPL-3.0 全文见 [COPYING](./COPYING)。
