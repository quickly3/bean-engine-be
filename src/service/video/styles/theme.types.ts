import { VideoScene } from '../video.types';

/** 主题包内单个 class 的清单项：name 需与 CSS 中的选择器一致 */
export interface ThemeClassEntry {
  /** class 名（如 "kicker"）或标签名（如 "h2"） */
  name: string;
  /** 用途说明，用于生成 AI 提示词的"可用 class"段落 */
  desc: string;
}

/** 可替换的视频页面主题包 */
export interface VideoTheme {
  /** 主题名，对应 themes/ 下的目录名与 video.frameTheme 配置值 */
  name: string;
  /** 完整样式表：注入每页 <style>，同时是封面与 AI 页面的锁定样式 */
  css: string;
  /** AI 页面生成允许使用的 class/标签清单（同时是输出校验白名单的依据） */
  classes: ThemeClassEntry[];
  /** AI 页面生成允许使用的 HTML 标签白名单 */
  allowedTags: string[];
}

/** 场景页渲染参数 */
export interface SceneRenderOptions {
  sceneIndex?: number;
  sceneTotal?: number;
  scenes?: VideoScene[];
  /** AI 生成的页面主体 HTML；缺省时回退按 type 的固定模板 */
  customBody?: string;
  /** 主题包样式表 */
  themeCss?: string;
}
