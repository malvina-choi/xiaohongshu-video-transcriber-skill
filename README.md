# 小红书指定用户视频下载转写 Skill

这个仓库提供一个 Codex Skill，用于半自动抓取指定小红书用户主页中的视频，按“下载一个、转写一个、删除视频文件、继续下一个”的方式生成转写结果，并整理到 Excel。

## 适用场景

- 需要整理某个小红书用户公开视频的口播文字
- 小红书页面需要登录或安全验证，纯接口抓取不稳定
- 希望降低磁盘占用，不保留下载的视频文件
- 希望任务可中断、可续跑、可重试失败项

## 核心流程

1. 使用真实 Chrome 用户目录打开小红书用户主页
2. 人工完成登录或安全验证
3. 脚本逐条点击视频卡片并监听媒体请求
4. 捕获视频地址后下载到临时目录
5. 使用 `faster-whisper` 本地转写
6. 保存 JSON 转写结果后立即删除视频文件
7. 将状态和文本回填到 Excel

## 仓库结构

```text
skills/xiaohongshu-video-transcriber/
  SKILL.md
  agents/openai.yaml
  scripts/
    xhs_one_by_one.mjs
    transcribe_one.py
    build_xhs_workbook.mjs
```

## 使用提示

这个 Skill 面向 Codex 使用。把 `skills/xiaohongshu-video-transcriber` 安装到 Codex skill 目录后，可用类似提示触发：

```text
使用 $xiaohongshu-video-transcriber 把这个小红书用户主页的前 30 条视频下载并转写成 Excel。
```

小红书有较强风控，脚本不会绕过验证码或登录限制。需要用户在打开的 Chrome 窗口中自行完成登录、安全验证或页面跳转。

## 隐私与安全

不要提交以下文件到 GitHub：

- Chrome 会话目录
- Cookie 或登录态 JSON
- 下载的视频文件
- 私有转写结果
- 平台接口调试响应

`.gitignore` 已默认排除这些运行产物。

