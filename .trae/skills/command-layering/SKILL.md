---
name: command-layering
description: Keep NestJS CLI command files limited to CLI and entry functions (run, Option getters, help output) and move business logic into util or service. Use when creating, refactoring, or reviewing a command file, or when the user asks to 优化 command 文件、拆分命令逻辑或命令分层. Do not use for unrelated service or util edits.
---

# Command 分层规范

适用于本项目 `src/commands/**.command.ts`（基于 nest-commander）的所有改动：新建命令、重构命令、review 命令。

## 核心规则

Command 文件只保留“描述 CLI 和入口”的内容：

- `@Command` 装饰器元数据
- `run()`：仅做参数解析后的子命令分发（`switch` 调用 service 方法）
- `@Option()` 标注的参数取值方法（如 `getSubCommand` / `getDate` / `getScene`）
- 帮助输出方法（如 `printRuntimeGuide` / `getCommandDescriptions`）

其余一律移出命令文件：

- 业务逻辑、阶段编排、文件读写、外部命令调用
- 私有辅助方法（`prepareWorkdir`、`readScript`、`loadOrBuildScript`、`printScenes` 等）
- 结果打印 / 报告输出（属于该阶段的具体逻辑，随逻辑一起搬走）

## 放到 service 还是 util

- **service**：有依赖注入、需要编排多个服务、有状态或阶段性流程。文件名形如 `<domain><Stage>.service.ts`，用 `@Injectable()`，并在对应 module 的 `providers` 注册。
- **util**：无依赖的纯函数（格式化、解析、ffmpeg 封装等）。放到 `<domain>/utils/`。
- 新增的 service 必须同步加入 module 的 import 与 providers，避免运行时解析失败。

## 命令文件改造步骤

1. 列出命令文件里所有 `private` 方法，逐一定位其归属 service 或 util。
2. 新建 service（如 `VideoStageService`），把方法原样迁入；方法签名与行为保持不变。
3. 命令构造函数只注入迁移后的 service（移除不再直接使用的依赖）。
4. `run()` 的每个 `case` 只调用一个 service 方法，例如：

   ```ts
   case 'fetch':
     await this.videoStageService.fetchSource(options?.date);
     break;
   ```

5. 保留 `@Option` 的 flags 与 description 不变，保证 CLI 行为兼容。
6. 运行 `npx eslint <改动文件>` 与 `npx tsc --noEmit` 验证；确认无新增报错。

## 参考实现

本仓库已按此规范改造：`src/commands/video.command.ts` 只保留 run / Option / 帮助输出，阶段逻辑集中在 `src/service/video/videoStage.service.ts`。可参照该结构处理其它命令。

## 自检清单

- [ ] 命令文件只剩 `run`、`@Option` 取值方法、帮助输出
- [ ] 没有业务逻辑、文件 IO、私有辅助方法残留在命令中
- [ ] 迁移的 service 已在 module 注册
- [ ] CLI flags / 子命令名 / 帮助文案未改变
- [ ] eslint 与 tsc 无新增报错
