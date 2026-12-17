# 《七步杀》APK 构建说明（GitHub Actions 云端打包）

> 你的电脑没有 Java / Android SDK / Gradle，**不用在本地装这些**。
> 我们把源码推到 GitHub，让 GitHub 云端机器（Actions）帮忙编译出 APK，你下载到手机安装即可。

---

## 一、准备 3 样东西

1. 一个 GitHub 账号（免费即可，注册：https://github.com/signup）
2. 电脑上安装 Git（https://git-scm.com/download/win，一路下一步）
3. 一台 Android 手机（用来装 APK 试玩）

> 不需要装 Java、不需要 Android Studio、不需要 Gradle。云端都准备好了。

---

## 二、第一次：把项目推到 GitHub

在项目根目录打开终端（Windows 可在文件夹空白处右键 →「在终端中打开」或用 Git Bash），依次执行：

```bash
# 1. 初始化本地仓库
git init

# 2. 把所有文件加入
git add .

# 3. 提交
git commit -m "初始化七步杀项目"

# 4. 去 GitHub 网页新建一个空仓库（例如叫 qibusha），
#    不要勾选 README / .gitignore 初始化。建好后复制仓库地址，形如：
#    https://github.com/你的用户名/qibusha.git

# 5. 关联并推送（把地址换成你自己的）
git remote add origin https://github.com/你的用户名/qibusha.git
git branch -M main
git push -u origin main
```

推送成功后，打开仓库网页确认文件都在。

---

## 三、触发构建（两种方式，选一个）

### 方式 A：打个版本标签（推荐，会同时生成 Release）

```bash
git tag v1.0.0
git push origin v1.0.0
```

`v` 开头的标签推送后会自动触发构建，并在仓库的 **Releases** 页面生成一个版本，APK 直接挂在上面。

### 方式 B：手动运行

1. 打开仓库网页 → 顶部 **Actions** 标签
2. 左侧选中 **Build Android APK**
3. 右侧点 **Run workflow** → 再点绿色的 **Run workflow**

两种方式都会开始构建，通常 3～8 分钟（首次会慢一些，因为要下载 Android 依赖）。

---

## 四、看进度和下载 APK

### 看进度
Actions 页面点进这次运行（最上面那条），能看到每一步状态：绿色 ✔ 成功，红色 ✘ 失败。

### 下载（两个入口）
- **Artifacts**：运行成功页面往下拉，找到 **qibusha-debug-apk**，点它下载（得到 zip，解压后是 `app-debug.apk`）。手动运行只有这个入口。
- **Releases**：用 `v` 标签触发的，进 **Releases** 页面，在对应版本下直接下载 `app-debug.apk`，无需解压。

---

## 五、把 APK 装到手机

1. 把 `app-debug.apk` 传到手机（微信 / QQ 文件传输、数据线拷贝、邮件都行）
2. 在手机上点开这个文件
3. 系统提示「禁止安装未知来源应用 / 允许安装来自此来源的应用」时，选择**允许**
   - 不同品牌说法不同，一般在 `设置 → 安全（或隐私）→ 安装未知应用 → 允许`
4. 按提示装完，桌面出现「七步杀」图标即可打开试玩

---

## 六、debug 版说明

- **能正常玩**：功能和正式版一致，只是用调试签名、没经过商店审核。
- **会提示风险**：安装时「未知来源」「可能有害」属正常提示，确认 APK 来自你自己的 GitHub 仓库即可。
- **不能覆盖正式版**：以后若有正式签名版，debug 版与其签名不同，不能互相覆盖，需先卸载再装。
- **体积略大**：debug 包含调试信息，比正式包大一些，属正常。

正式发布签名方案见 [版本方案.md](版本方案.md)。

---

## 七、构建失败怎么排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `npm ci` 报 "can only install with an existing package-lock.json" | 没提交 lock 文件 | 已做兜底：无 lock 时自动改用 `npm install`。若仍报，确认 workflow 是最新版 |
| 报 `android/` 目录不存在 | 首次没有原生工程 | 已做兜底：workflow 会自动 `npx cap add android`。若仍失败，见下方「兜底方案」 |
| Gradle 下载慢 / 超时 | 云端首次拉依赖 | 重跑一次（Actions 页面 → Re-run jobs），第二次通常就快了 |
| `gradlew: Permission denied` | 没执行权限 | 已做兜底：workflow 里有 `chmod +x android/gradlew` |
| 编译报 JDK 版本错 | 环境不对 | workflow 已固定 JDK 17 + Node 20，正常不会出现 |
| 上传 artifact 报 `if-no-files-found` | APK 路径不对 | 不要改 `webDir`，也不要改工程目录结构 |
| 竖屏 / 明文没生效 | manifest 被覆盖 | 确认 workflow 里「锁定竖屏并禁止明文 HTTP」那一步是绿色 ✔ |

### 兜底方案：本地生成 android/ 目录再提交

如果 workflow 因缺少原生工程失败，在你电脑（**只需 Node，不需要 Java/SDK**）执行一次：

```bash
npm install
npx cap add android
git add android
git commit -m "添加 Capacitor android 原生工程"
git push
```

然后再触发一次构建即可。`cap add` 只是生成目录，不需要编译，所以本机没 SDK 也能做。

> 注意：`android/` 提交后，后续 `cap sync` 会更新它。若本地手动改过它，记得一起提交。

---

## 八、改了代码后怎么更新 APK

重复上面的推送 + 打标签：

```bash
git add .
git commit -m "更新：xxx"
git push
git tag v1.0.1
git push origin v1.0.1
```

版本号规则见 [版本方案.md](版本方案.md)。
