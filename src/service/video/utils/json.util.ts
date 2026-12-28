import { Logger } from '@nestjs/common';

/**
 * 解析 LLM 返回的 JSON：剥掉 markdown 代码块、提取首尾大括号之间的内容；
 * 解析失败时先修复常见格式问题（字符串内裸换行/制表符、尾逗号）再重试
 */
export function parseModelJson<T>(content: string, logger?: Logger): T {
  const cleaned = content
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('LLM 返回内容中未找到 JSON 对象');
  }
  const jsonText = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(jsonText) as T;
  } catch {
    logger?.warn('LLM 返回的 JSON 存在格式问题，自动修复后重新解析');
    return JSON.parse(repairJsonText(jsonText)) as T;
  }
}

/**
 * 逐字符修复 JSON 文本：只处理字符串字面量内部的裸控制字符与对象/数组末尾的逗号
 */
export function repairJsonText(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      if (escaped) {
        escaped = false;
        out += ch;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        out += ch;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === '"') {
      inString = true;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}
