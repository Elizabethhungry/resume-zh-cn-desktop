# 中文简历编辑器

本项目基于 billryan/resume 的简体中文 XeLaTeX 模板，新增 Windows 表单编辑、本地草稿自动保存、PDF 预览和离线导出。 [原 GitHub 仓库](https://github.com/billryan/resume) [原简体中文分支](https://github.com/billryan/resume/tree/zh_CN)

示例中的姓名、联系方式和经历均为虚构演示资料。

- 编辑、排序、移除和恢复简历栏目或字段。
- 自动保存一份本地草稿，重启后继续编辑。
- 使用原模板的 A4 排版。完整安装包自带 XeLaTeX，支持离线安装和使用。

## 从源码运行

构建环境为 Windows x64 和 Node.js 24 或更新版本。首次准备需要联网下载依赖和便携 TeX Live。

```powershell
npm ci
npm run prepare:tex
npm start
```

`npm test` 运行自动化测试。`npm run dist` 在 `dist/` 中生成 Windows x64 离线安装包。

草稿和导出的 PDF 包含使用者自己填写的内容。项目的 `.gitignore` 已加入常见的草稿、PDF、构建产物和本地配置文件规则。

## 单独使用 LaTeX 模板

[resume-zh_CN.tex](resume-zh_CN.tex) 是一份可编辑的简体中文示例。已有相应 XeLaTeX 环境时，在项目目录执行 `xelatex resume-zh_CN.tex` 即可生成 PDF。模板引用的字体和样式文件位于项目中。

## 许可与致谢

简历排版源自 billryan/resume。本项目保留上游 MIT 许可。 [本项目 LICENSE](LICENSE) [原项目许可证](https://github.com/billryan/resume/blob/zh_CN/LICENSE)

字体许可证见 [Noto Serif CJK](fonts/NotoSerifCJKsc/OFL.txt)、[TeX Gyre Termes](desktop/licenses/GUST-FONT-LICENSE.txt) 和 [Font Awesome 4](desktop/licenses/FontAwesome-OFL.txt)。便携编译组件及其源码位置见 [TeX Live 第三方说明](desktop/third-party-tex.txt)。
