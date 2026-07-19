# Evenote

Evenote 是一个面向 macOS 和 Windows 的轻量、本地优先桌面笔记工具。它不需要账号，不做云同步，正文以 Markdown 文件保存，SQLite 只保存索引和标签关系。

## 技术栈

- Electron
- Vue 3 + Vite + TypeScript
- TipTap Editor
- SQLite via sql.js

## MVP 功能

- 三栏布局：标签导航、笔记列表、编辑区域
- 标签分类：创建、重命名、删除
- 新建笔记无需填写标题，自动从正文前几个文字生成标题
- 在当前标签下新建时自动归入该标签，未选择标签时显示在“未分类”
- 笔记列表只显示标题和更新时间
- 排序：按更新时间、按创建时间、按标题
- TipTap 编辑：粗体、斜体、删除线、1-6 级标题、列表、待办、引用、分割线、链接、颜色、代码块、图片、表格
- 工具栏使用标题、列表段落、颜色等轻量下拉菜单
- 300ms 自动保存
- 顶部“文件”菜单可选择自动保存文件夹
- 搜索笔记
- 导出 Markdown / TXT
- 当前笔记独立窗口打开
- macOS 打包生成 `.app`、`.dmg`、`.zip`
- Windows 打包生成 `.exe` 安装程序

## 本地开发

```bash
npm install
npm run dev
```

## 打包 macOS 应用

```bash
npm run dist:mac
```

打包产物在 `release` 目录。

## 打包 Windows 应用

```bash
npm run dist:win
```

Windows 安装包同样生成在 `release` 目录。

## 数据位置

默认数据目录：

```text
~/Documents/EvenNoteData
```

笔记正文：

```text
EvenNoteData/notes/*.md
```

索引数据库位于应用数据目录：

```text
evennote-index.sqlite
```
