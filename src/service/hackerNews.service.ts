import { Injectable } from '@nestjs/common';
import * as _ from 'lodash';
import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import moment from 'moment';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from 'src/prisma/prisma.service';
import { CAT_TITLES_PROMPT } from 'src/prompts/cat-titles.prompt';
import { TRANSLATE_TITLES_PROMPT } from 'src/prompts/translate-titles.prompt';
import { AI_DAILY_REPORT_PROMPT } from 'src/prompts/ai-daily-report.prompt';
import { AI_DAILY_REPORT_MD_PROMPT } from 'src/prompts/ai-daily-report-md.prompt';
import { AI_NEWS_DAILY_PROMPT } from 'src/prompts/ai-news-daily.prompt';
import { HACKNEWS_DAILY_REPORT_PROMPT } from 'src/prompts/hacknews-daily-report.prompt';
import { REFINE_SUBCATEGORIES_PROMPT } from 'src/prompts/refine-subcategories.prompt';
import { HACKNEWS_CATEGORY } from 'src/enum/enum';
import { GEN_SUBCATEGORIES_PROMPT } from 'src/prompts/gen-subcategories.prompt';
import {
  SUMMARIZE_CONTENT_PROMPT,
  SUMMARIZE_CONTENT_WITH_SELECTION_PROMPT,
} from 'src/prompts/summarize-content.prompt';
import { HackNewsVideoSelectionService } from './hacknews/hackNewsVideoSelection.service';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { DeepSeekService } from './ai/deepseek.service';
import { DeepSeekFetchResponse, DeepSeekSearchResult } from './ai/ds.interface';
import { FeishuRobot } from './feishu/feishuRobot';
import { ArkAiService } from './ai/arkAi.service';

export enum recordStatus {
  PENDING = 'pending',
  TRANSLATED = 'translated',
  TRANSLATED_FAILED = 'translated_failed',
  CATEGORIZED = 'categorized',
  CATEGORIZED_FAILED = 'categorized_failed',
}

@Injectable()
export class HackerNewsService {
  llmType = 'deepseek'; // 'deepseek' | 'minimax' - 可通过配置或环境变量动态设置
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly deepSeekService: DeepSeekService,
    private readonly arkAiService: ArkAiService,
    private readonly videoSelectionService: HackNewsVideoSelectionService,
  ) {}
  headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/97.0.4692.99 Safari/537.36',
    Accept: '*/*',
    'Accept-Encoding': 'gzip, deflate, br',
    Connection: 'keep-alive',
  };

  async getItem(id) {
    try {
      const url = `https://hacker-news.firebaseio.com/v0/item/${id}.json?print=pretty`;

      const response = await axios.get(url, {
        headers: this.headers,
      });
      return response.data;
    } catch (error) {
      console.log(error);
    }
  }

  async getTopStories() {
    try {
      const url =
        'https://hacker-news.firebaseio.com/v0/topstories.json?print=pretty';

      // const url = 'https://www.baidu.com';

      const response = await axios.get(url, {
        headers: this.headers,
      });

      return response.data;
    } catch (error) {
      console.error(error);
    }
  }

  async getNewStories() {
    try {
      const url =
        'https://hacker-news.firebaseio.com/v0/newstories.json?print=pretty';

      // const url = 'https://www.baidu.com';

      const response = await axios.get(url, {
        headers: this.headers,
      });

      return response.data;
    } catch (error) {
      console.log(error);
    }
  }

  async getTopStoriesParsed() {
    const ids = await this.getTopStories();

    const stories = [];
    const titles = [];
    for (const id of ids) {
      const resp = await this.getItem(id);
      const item = {
        title: resp.title,
        url: resp.url,
        time: moment(parseInt(`${resp.time}000`)).format('YYYY-MM-DD'),
      };
      titles.push(resp.title);
      stories.push(item);
    }
  }

  async getNewStories2() {
    let ids = await this.getNewStories();

    const stories = [];
    const titles = [];
    const datas = [];

    const records = await this.prisma.hackNews.findMany({
      where: {
        id: {
          in: ids,
        },
      },
    });

    const existingIds = records.map((record) => record.id);

    // Filter out IDs that already exist in the database
    ids = ids.filter((id) => !existingIds.includes(id));
    const ids_chunk = _.chunk(ids, 10);

    const total = ids.length;
    let current = 0;

    for (const _ids of ids_chunk) {
      const promises = _ids.map((id) => this.getItem(id));
      const results = await Promise.allSettled(promises);

      for (let i = 0; i < results.length; i++) {
        console.log(`Processing ${++current} of ${total}`);
        const res = results[i];
        const id: any = _ids[i];

        if (res.status !== 'fulfilled' || !res.value) {
          console.log(`Failed to fetch item with ID: ${id}`);
          continue;
        }

        const resp = res.value;
        const item = {
          title: resp.title,
          url: resp.url,
          time: moment(parseInt(`${resp.time}000`)).format('YYYY-MM-DD'),
        };
        titles.push(resp.title);
        stories.push(item);
        delete resp.kids;

        const subTitilePrefixes = ['Show HN: ', 'Ask HN: '];
        for (const prefix of subTitilePrefixes) {
          if (resp.title.startsWith(prefix)) {
            resp.title = resp.title.replace(prefix, '');
            resp.subTitle = prefix.trim().replace(':', '');
            break;
          }
        }

        resp.state = recordStatus.PENDING;
        // 从 url 中提取域名单独保存，便于按来源域名统计/过滤
        resp.domain = this.getDomain(resp.url);
        datas.push(resp);
      }
    }

    await this.prisma.hackNews.createMany({
      data: datas,
    });
    return ids;
  }

  async transRecords(ids = []) {
    const where = {
      state: recordStatus.PENDING,
      title: {
        not: null,
      },
    };

    if (ids.length > 0) {
      where['id'] = { in: ids };
    }
    const allRecords = await this.prisma.hackNews.findMany({
      where,
      orderBy: {
        id: 'desc',
      },
    });
    const total = allRecords.length;
    let current = 0;
    const chunkRecords = _.chunk(allRecords, 100);

    for (const records of chunkRecords) {
      current += records.length;
      console.log(`Translating records: ${current} / ${total}`);
      const _records: any = _.chunk(records, 20);

      const promises = _records.map(async (recs) => {
        const ids = recs.map((record) => record.id);
        const titles = recs.map((record) => record.title);

        let titles_cn: any = '';
        try {
          titles_cn = await this.gptTrans(titles);
        } catch (error) {
          console.error('Error translating records:', error);
          return ids.map((id) => ({
            id,
            title_cn: null,
            state: recordStatus.TRANSLATED_FAILED,
          }));
        }

        const resultArray = Array.isArray(titles_cn) ? titles_cn : [titles_cn];
        return resultArray.map((d: string, i: number) => {
          return {
            id: ids[i],
            title_cn: d,
            state: recordStatus.TRANSLATED,
          };
        });
      });
      const results = await Promise.allSettled(promises);

      for (const res of results) {
        if (res.status === 'fulfilled') {
          const recordsToUpdate = res.value;
          for (const record of recordsToUpdate) {
            await this.prisma.hackNews.update({
              where: {
                id: record.id,
              },
              data: {
                title_cn: record.title_cn,
                state: record.state,
              },
            });
          }
        } else {
          console.error('Error translating records:', res.reason);
        }
      }
    }
  }

  async cateRecords(ids = []) {
    const where = {
      state: recordStatus.TRANSLATED,
      title_cn: {
        not: null,
      },
    };

    if (ids.length > 0) {
      where['id'] = { in: ids };
    }

    const allRecords = await this.prisma.hackNews.findMany({
      where,
      orderBy: {
        id: 'desc',
      },
    });
    const total = allRecords.length;
    let current = 0;
    const chunkRecords = _.chunk(allRecords, 100);

    for (const records of chunkRecords) {
      current += records.length;
      console.log(`Cate records: ${current} / ${total}`);
      const _records: any = _.chunk(records, 20);

      const promises = _records.map(async (recs) => {
        const ids = recs.map((record) => record.id);
        const titles_cn = recs.map((record) => record.title_cn);

        let cates: any = '';
        try {
          cates = await this.aiCate(titles_cn);
        } catch (error) {
          console.error('Error categorizing records:', error);
          await this.prisma.hackNews.updateMany({
            where: {
              id: { in: ids },
            },
            data: {
              state: recordStatus.CATEGORIZED_FAILED,
            },
          });
          return ids.map((id) => ({
            id,
            category: null,
            state: recordStatus.CATEGORIZED_FAILED,
            level: null,
          }));
        }
        // const cates = await this.aiCate(titles_cn);

        const resultArray = Array.isArray(cates) ? cates : [cates];
        return resultArray.map((d: string, i: number) => {
          return {
            id: ids[i],
            level: cates[i][0],
            category: cates[i][1],
            state: recordStatus.CATEGORIZED,
          };
        });
      });
      const results = await Promise.allSettled(promises);

      for (const res of results) {
        if (res.status === 'fulfilled') {
          const recordsToUpdate = res.value;
          for (const record of recordsToUpdate) {
            await this.prisma.hackNews.update({
              where: {
                id: record.id,
              },
              data: {
                category: record.category,
                state: record.state,
                level: record.level,
              },
            });
          }
        } else {
          console.error('Error translating records:', res.reason);
        }
      }
    }
  }

  private async callLLM(prompt: string) {
    switch (this.llmType) {
      case 'glm':
        return this.callGLM(prompt);
      case 'deepseek':
        return this.callDeepSeek(prompt);
      case 'minimax':
        return this.callMinimax(prompt);
      case 'minimax-openai':
        return this.callMinimaxOpenAi(prompt);
      default:
        throw new Error(`Unsupported LLM type: ${this.llmType}`);
    }
  }

  private async callGLM(prompt: string): Promise<string> {
    const resp = await this.arkAiService.chatWithSystem({
      system: '',
      message: prompt,
      type: 'glm',
    });

    if (typeof resp === 'string') {
      return resp;
    }
    return '';
  }

  private async callDeepSeek(prompt: string): Promise<string> {
    const params: any = {
      system: '',
      message: prompt,
      type: 'flash',
      // 默认关闭思考，降低耗时与 token 消耗
      thinking: { type: 'disabled' },
    };
    const resp = await this.deepSeekService.chatWithSystem(params);

    if (typeof resp === 'string') {
      return resp;
    }
    return '';
  }

  private async callMinimax(prompt: string): Promise<string> {
    if (!prompt || !prompt.trim()) {
      throw new Error('MiniMax 请求内容为空，已跳过本页');
    }

    const minimaxApiKey = this.configService.get<string>('minimax.apiKey');
    const minimaxModel = this.configService.get<string>('minimax.model');
    const minimaxBaseURL = this.configService.get<string>('minimax.apiUrl');

    const minimaxClient = new Anthropic({
      apiKey: minimaxApiKey,
      baseURL: minimaxBaseURL,
    });

    const resp = await minimaxClient.messages.create({
      model: minimaxModel,
      max_tokens: 4096,
      messages: [{ role: 'user', content: prompt }],
      thinking: {
        type: 'disabled',
      },
    });

    const messageContent = resp.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    if (!messageContent) {
      throw new Error('MiniMax 返回为空');
    }

    return messageContent;
  }

  private async callMinimaxOpenAi(prompt: string): Promise<string> {
    if (!prompt || !prompt.trim()) {
      throw new Error('MiniMax 请求内容为空，已跳过本页');
    }

    const minimaxApiKey = this.configService.get<string>('minimax.apiKey');
    const minimaxModel = this.configService.get<string>('minimax.model');
    const minimaxBaseURL = this.configService.get<string>('minimax.baseApiUrl');

    if (!minimaxApiKey || !minimaxModel || !minimaxBaseURL) {
      throw new Error(
        'MiniMax 配置不完整，请检查 minimax.apiKey/model/baseApiUrl',
      );
    }

    const client = new OpenAI({
      apiKey: minimaxApiKey,
      baseURL: minimaxBaseURL,
    });

    const completion = await client.chat.completions.create({
      model: minimaxModel,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 4096,
    });

    const content: any = completion.choices?.[0]?.message?.content;

    console.log(content);
    const messageContent =
      typeof content === 'string'
        ? content.trim()
        : Array.isArray(content)
          ? content
              .map((part: any) =>
                typeof part?.text === 'string' ? part.text : '',
              )
              .join('\n')
              .trim()
          : '';

    if (!messageContent) {
      throw new Error('MiniMax 返回为空');
    }

    return messageContent;
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 调用 LLM 并解析为 JSON 数组：
   * 自动剥离 markdown 代码块包裹、修复裸换行/尾逗号，校验返回数量与结构，失败自动重试
   */
  private async callLLMJsonArray(
    prompt: string,
    expectedCount: number,
    validate?: (arr: any[]) => boolean,
    maxRetries = 3,
  ) {
    let lastError: Error = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const respContent = await this.callLLM(prompt);
        if (!respContent || !respContent.trim()) {
          throw new Error('LLM 返回为空');
        }
        const cleaned = respContent
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```\s*$/, '')
          .trim();
        const parsed = JSON.parse(this.repairJsonText(cleaned));
        if (!Array.isArray(parsed)) {
          throw new Error(`返回的不是数组：${typeof parsed}`);
        }
        if (parsed.length !== expectedCount) {
          throw new Error(
            `返回条数不符：期望 ${expectedCount}，实际 ${parsed.length}`,
          );
        }
        if (validate && !validate(parsed)) {
          throw new Error('返回结果结构校验未通过');
        }
        return parsed;
      } catch (error) {
        lastError = error;
        console.warn(
          `LLM JSON 解析失败（第 ${attempt}/${maxRetries} 次）：${error.message}`,
        );
        if (attempt < maxRetries) {
          await this.sleep(1000 * attempt);
        }
      }
    }
    throw lastError;
  }

  async gptTrans(titles) {
    console.log(
      moment().format('YYYY-MM-DD HH:mm:ss'),
      'Translating titles via DeepSeek',
    );
    const titles_string = JSON.stringify(titles);
    const prompt = `${TRANSLATE_TITLES_PROMPT}\n${titles_string}`;
    return this.callLLMJsonArray(prompt, titles.length);
  }

  async aiCate(titles) {
    console.log(
      moment().format('YYYY-MM-DD HH:mm:ss'),
      'Cate titles via DeepSeek',
    );
    const titles_string = JSON.stringify(titles);
    const prompt = `${CAT_TITLES_PROMPT}\n${titles_string}`;
    return this.callLLMJsonArray(prompt, titles.length, (arr) =>
      arr.every(
        (item) =>
          Array.isArray(item) &&
          typeof item[0] === 'number' &&
          typeof item[1] === 'string',
      ),
    );
  }

  /**
   * 根据 HackerNews ID 抓取原文并生成中文摘要
   * 1. 从 DB 获取记录的 url
   * 2. 调用 DeepSeek fetchPage 抓取网页内容（Markdown），保存到 content 字段
   * 3. 调用 LLM 用中文提取重要内容，保存到 summary_cn 字段
   *    AI 应用类新闻在同一次调用中顺带完成选题六维打分并落库（已有分析记录则跳过）
   * @param id HackerNews 记录 ID
   */
  async fetchContentAndSummarize(id: number) {
    const record = await this.prisma.hackNews.findUnique({
      where: { id },
    });

    if (!record) {
      throw new Error(`HackNews 记录不存在: ${id}`);
    }
    if (!record.url) {
      throw new Error(`HackNews 记录 ${id} 没有 url，无法抓取`);
    }

    console.log(`[${id}] 抓取页面: ${record.url}`);
    const domain = this.getDomain(record.url);

    // 检查该 domain 是否已有 DeepSeek 抓取失败记录，有则跳过抓取，改用搜索补全摘要
    const knownFailure = domain
      ? await this.prisma.fetchFailedDomain.findUnique({ where: { domain } })
      : null;

    let page: DeepSeekFetchResponse | null = null;
    let fetchError: string | null = null;

    if (knownFailure) {
      fetchError = knownFailure.error ?? '';
      console.warn(
        `[${id}] domain ${domain} 已有 DeepSeek 失败记录（${fetchError}），跳过抓取，改用搜索补全摘要`,
      );
    } else {
      try {
        page = await this.deepSeekService.fetchPage({ url: record.url });
      } catch (err) {
        fetchError = String(_.get(err, 'message', err));
        console.warn(
          `[${id}] DeepSeek 抓取失败（${fetchError}），记录 domain 并改用搜索补全摘要`,
        );
        if (domain) {
          await this.prisma.fetchFailedDomain.upsert({
            where: { domain },
            create: { domain, error: fetchError },
            update: { error: fetchError },
          });
        }
      }
    }

    let sourceText = '';
    if (page?.content) {
      sourceText = page.content;
    } else {
      // 抓取失败：改用 DeepSeek 搜索获取素材，补全中文摘要
      sourceText = await this.searchContentForSummary(
        id,
        record.title,
        record.url,
        fetchError,
      );
      console.log(
        `[${id}] 抓取失败，已通过搜索补全素材（${sourceText.length} 字符）`,
      );
    }

    // 无论抓取成功与否，都把本次抓取的正文保存到 content
    await this.prisma.hackNews.update({
      where: { id },
      data: { content: sourceText },
    });
    console.log(
      `[${id}] 正文已保存（${sourceText.length} 字符），正在生成中文摘要...`,
    );

    // AI 应用类新闻：摘要与选题六维打分合并进同一次 LLM 调用，省掉后续单独的批量打分请求
    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    const withSelection = record.category === HACKNEWS_CATEGORY.AI_APPLICATION;
    let summaryCn = '';
    let selectionSaved: { created: boolean; reason: string } | null = null;

    if (withSelection) {
      const prompt = `${SUMMARIZE_CONTENT_WITH_SELECTION_PROMPT}\n\n标题：${record.title ?? ''}\n\n正文：\n${sourceText.slice(0, 30000)}`;
      const parsed = this.parseSummaryWithSelection(await this.callLLM(prompt));
      summaryCn = parsed.summaryCn;

      selectionSaved =
        await this.videoSelectionService.saveSelectionFromSummary({
          hackNewsId: id,
          createdAt: record.createdAt,
          totalScore: parsed.selection?.totalScore,
          dimensions: parsed.selection?.dimensions,
          reason: parsed.selection?.reason,
          hook: parsed.selection?.hook,
        });
    } else {
      const prompt = `${SUMMARIZE_CONTENT_PROMPT}\n\n标题：${record.title ?? ''}\n\n正文：\n${sourceText.slice(0, 30000)}`;
      summaryCn = await this.callLLM(prompt);
    }

    await this.prisma.hackNews.update({
      where: { id },
      data: { summary_cn: summaryCn },
    });
    if (selectionSaved) {
      console.log(
        `[${id}] 中文摘要已保存；选题打分${
          selectionSaved.created
            ? '已落库'
            : `未落库（${selectionSaved.reason}，由后续维度打分兜底）`
        }`,
      );
    } else {
      console.log(`[${id}] 中文摘要已保存`);
    }

    return {
      id,
      contentLength: sourceText.length,
      summaryCn,
      selectionSaved: selectionSaved?.created ?? false,
    };
  }

  /**
   * 解析「摘要 + 选题打分」合并输出：
   * 模型未按 JSON 输出时整段视为纯摘要（打分交给后续维度打分兜底）；
   * JSON 损坏时先做字符串内裸控制字符/尾逗号修复再解析，仍失败则抛错等待重试
   */
  private parseSummaryWithSelection(text: string): {
    summaryCn: string;
    selection?: {
      totalScore?: number;
      dimensions?: unknown;
      reason?: string;
      hook?: string;
    };
  } {
    const cleaned = (text || '')
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) {
      return { summaryCn: cleaned };
    }

    const jsonText = cleaned.slice(start, end + 1);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      try {
        parsed = JSON.parse(this.repairJsonText(jsonText));
      } catch {
        // 常见损坏：summary_cn 字符串内含未转义双引号，repair 状态机会提前截断字符串。
        // 改为按字段直接抢救，摘要救得出来就落库，打分交给后续维度打分兜底
        const salvaged = this.salvageSummaryWithSelection(jsonText);
        if (salvaged) {
          console.log(
            '合并输出 JSON 修复失败，已按字段抢救出摘要，打分可能缺失',
          );
          return salvaged;
        }
        throw new Error('摘要合并输出 JSON 解析失败');
      }
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof (parsed as Record<string, unknown>).summary_cn !== 'string'
    ) {
      throw new Error('摘要合并输出缺少 summary_cn 字符串字段');
    }

    const obj = parsed as {
      summary_cn: string;
      selection?: unknown;
    };
    return {
      summaryCn: obj.summary_cn,
      selection: this.normalizeSelection(obj.selection),
    };
  }

  /**
   * 从损坏的 JSON 文本中按字段抢救：
   * 1) 定位 "summary_cn" 的字符串值（以 "selection" 键或文本末尾为界）；
   * 2) 定位 "selection" 的花括号子对象，单独尝试解析
   */
  private salvageSummaryWithSelection(jsonText: string): {
    summaryCn: string;
    selection?: {
      totalScore?: number;
      dimensions?: unknown;
      reason?: string;
      hook?: string;
    };
  } | null {
    const summary = this.extractJsonStringValue(jsonText, 'summary_cn');
    if (!summary) {
      return null;
    }

    let selection;
    const selIdx = jsonText.indexOf('"selection"');
    if (selIdx !== -1) {
      const braceStart = jsonText.indexOf('{', selIdx);
      const objText =
        braceStart !== -1
          ? this.extractBalancedObject(jsonText, braceStart)
          : null;
      if (objText) {
        let sel: unknown;
        try {
          sel = JSON.parse(objText);
        } catch {
          try {
            sel = JSON.parse(this.repairJsonText(objText));
          } catch {
            sel = null;
          }
        }
        if (sel) {
          selection = this.normalizeSelection(sel);
        }
      }
    }
    return { summaryCn: summary, selection };
  }

  /** 提取 JSON 对象中指定键的字符串值（容忍值内含未转义引号，以相邻键名或文本末尾为界） */
  private extractJsonStringValue(text: string, key: string): string | null {
    const keyIdx = text.indexOf(`"${key}"`);
    if (keyIdx === -1) {
      return null;
    }
    const colonIdx = text.indexOf(':', keyIdx);
    if (colonIdx === -1) {
      return null;
    }
    const openQuote = text.indexOf('"', colonIdx);
    if (openQuote === -1) {
      return null;
    }
    let stop = text.length;
    const nextKeyIdx = text.indexOf('"selection"', openQuote + 1);
    if (nextKeyIdx !== -1) {
      stop = nextKeyIdx;
    }
    const raw = text
      .slice(openQuote + 1, stop)
      .replace(/["\s,]+$/, '')
      .replace(/\\(.)/g, (_, c: string) => {
        if (c === 'n') return '\n';
        if (c === 't') return '\t';
        if (c === 'r') return '';
        return c;
      });
    return raw || null;
  }

  /** 从 startIdx 起提取一个配平的花括号对象（字符串感知），未配平返回 null */
  private extractBalancedObject(text: string, startIdx: number): string | null {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return text.slice(startIdx, i + 1);
        }
      }
    }
    return null;
  }

  private normalizeSelection(raw: unknown):
    | {
        totalScore?: number;
        dimensions?: unknown;
        reason?: string;
        hook?: string;
      }
    | undefined {
    if (!raw || typeof raw !== 'object') {
      return undefined;
    }
    const obj = raw as {
      totalScore?: unknown;
      dimensions?: unknown;
      reason?: unknown;
      hook?: unknown;
    };
    return {
      totalScore:
        typeof obj.totalScore === 'number' ? obj.totalScore : undefined,
      dimensions: obj.dimensions,
      reason: typeof obj.reason === 'string' ? obj.reason : undefined,
      hook: typeof obj.hook === 'string' ? obj.hook : undefined,
    };
  }

  /**
   * 逐字符修复 JSON 文本：只处理字符串字面量内部的裸控制字符与对象/数组末尾的逗号
   */
  private repairJsonText(text: string): string {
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

  /**
   * 抓取失败时的搜索兜底：用 DeepSeek 搜索获取相关素材，拼装成可供摘要使用的正文
   */
  private async searchContentForSummary(
    id: number,
    title: string | null,
    url: string,
    fetchError: string | null,
  ): Promise<string> {
    let results: DeepSeekSearchResult[] = [];
    let searchError: string | null = null;

    try {
      const resp = await this.deepSeekService.search({
        query: (title || url).slice(0, 128),
        count: 5,
        ori_question: (title || url).slice(0, 128),
        need_content: true,
      });
      results = resp.results ?? [];
    } catch (err) {
      searchError = String(_.get(err, 'message', err));
    }

    const parts = results
      .filter((r) => r.summary || r.content || r.snippet)
      .map((r) => {
        const body = (r.content || r.summary || r.snippet || '').slice(0, 5000);
        return `## ${r.title}\n来源：${r.url}\n${r.summary ? r.summary + '\n' : ''}${body}`;
      })
      .filter((text) => text.trim().length > 0);

    if (!parts.length) {
      throw new Error(
        `[${id}] DeepSeek 抓取失败且搜索补全失败（抓取: ${fetchError ?? '未知'}；搜索: ${searchError ?? '无结果'})`,
      );
    }

    return parts.join('\n\n');
  }

  /**
   * 回填历史 HackNews 记录的 domain 字段
   * 与 getNewStories2 入库逻辑保持一致：从 url 解析 hostname 写入 domain。
   * 只处理 url 非空且 domain 为空的记录，可重复执行。
   * @param batchSize 每批处理的记录数
   */
  async backfillDomain(batchSize = 1000) {
    const where = { url: { not: null }, domain: null };
    const total = await this.prisma.hackNews.count({ where });
    console.log(`待回填记录数: ${total}`);

    let lastId = 0;
    let processed = 0;
    let updated = 0;
    let skipped = 0;

    while (true) {
      const records = await this.prisma.hackNews.findMany({
        where: { ...where, id: { gt: lastId } },
        select: { id: true, url: true },
        orderBy: { id: 'asc' },
        take: batchSize,
      });

      if (records.length === 0) break;
      lastId = records[records.length - 1].id;

      // 按 domain 分组，减少 update 次数
      const groups = new Map<string, number[]>();
      for (const record of records) {
        const domain = this.getDomain(record.url);
        if (!domain) {
          skipped++;
          continue;
        }
        const ids = groups.get(domain) ?? [];
        ids.push(record.id);
        groups.set(domain, ids);
      }

      for (const [domain, ids] of groups) {
        const res = await this.prisma.hackNews.updateMany({
          where: { id: { in: ids } },
          data: { domain },
        });
        updated += res.count;
      }

      processed += records.length;
      console.log(`回填进度: ${processed} / ${total}`);
    }

    console.log(
      `回填完成: 处理 ${processed} 条，更新 ${updated} 条，url 无法解析跳过 ${skipped} 条`,
    );
    return { total, processed, updated, skipped };
  }

  /** 从 URL 提取 hostname，解析失败返回 null */
  private getDomain(url: string): string | null {
    try {
      return new URL(url).hostname;
    } catch {
      return null;
    }
  }

  async getAiNewsByDate(
    date?: string,
    category = HACKNEWS_CATEGORY.AI_APPLICATION,
    take = 50,
  ) {
    const targetDate = date
      ? moment(date, 'YYYY-MM-DD')
      : moment().startOf('day');

    const news = await this.prisma.hackNews.findMany({
      select: {
        title_cn: true,
        title: true,
        category: true,
        level: true,
        url: true,
      },
      where: {
        createdAt: {
          gte: targetDate.startOf('day').toDate(),
          lte: targetDate.endOf('day').toDate(),
        },
        ...(category && { category }),
        title_cn: { not: null },
        url: { not: null },
      },
      orderBy: { score: 'desc' },
      ...(take && { take }),
    });
    console.log(
      moment().format('YYYY-MM-DD HH:mm:ss'),
      `Fetched ${news.length} AI news for date: ${targetDate.format(
        'YYYY-MM-DD',
      )}`,
    );

    return news;
  }

  async generateAiDailyReport(date?: string) {
    const news = await this.getAiNewsByDate(date);

    if (news.length === 0) {
      return {
        date: date || moment().format('YYYY-MM-DD'),
        total: 0,
        summary: '当天暂无 AI 相关新闻',
        categories: [],
        highlights: [],
        news: [],
      };
    }

    const input = news.map((n) => ({ title_cn: n.title_cn, url: n.url }));
    const prompt = `${AI_DAILY_REPORT_PROMPT}${JSON.stringify(input)}`;
    const respContent = await this.callLLM(prompt);

    // Strip markdown code fences if present
    const cleaned = respContent
      .replace(/^```(?:json)?\n?/, '')
      .replace(/\n?```$/, '')
      .trim();
    const report = JSON.parse(cleaned);

    return {
      date: date || moment().format('YYYY-MM-DD'),
      total: news.length,
      ...report,
      news,
    };
  }

  /**
   * 生成 Markdown 格式的 AI 每日报告，并写入 output 目录
   * @param date 报告日期，不传则使用当天
   * @returns 包含文件路径和报告内容的对象
   */
  async generateAiDailyReportMd(date?: string) {
    const targetDate = date || moment().format('YYYY-MM-DD');

    const news = await this.getAiNewsByDate(targetDate);

    if (news.length === 0) {
      const emptyContent = `# AI 日报 · ${targetDate}\n\n> 面向全栈开发者的每日 AI 技术情报\n\n## 📌 今日概览\n\n当天暂无 AI 相关新闻\n`;
      const filePath = await this.writeDailyReportMd(targetDate, emptyContent);
      return { date: targetDate, total: 0, filePath, content: emptyContent };
    }

    const input = news.map((n) => ({ title_cn: n.title_cn, url: n.url }));
    const prompt = `${AI_DAILY_REPORT_MD_PROMPT}${JSON.stringify(input)}`;
    const respContent = await this.callLLM(prompt);

    // 替换日期占位符
    const content = respContent
      .replace(/^```(?:markdown)?\n?/, '')
      .replace(/\n?```$/, '')
      .trim()
      .replace('{{date}}', targetDate);

    const filePath = await this.writeDailyReportMd(targetDate, content);

    return {
      date: targetDate,
      total: news.length,
      filePath,
      content,
    };
  }

  /**
   * 生成 Markdown 格式的 AI 摸鱼日报，并写入 output 目录
   * @param date 报告日期，不传则使用当天
   * @returns 包含文件路径和报告内容的对象
   */
  async generateNewsDailyReportMd(date?: string) {
    const targetDate = date || moment().subtract(1, 'day').format('YYYY-MM-DD');
    // 报告标题使用次日日期：今天生成的是对昨天新闻的总结，呈现为"明日期"的日报
    const reportDate = moment(targetDate, 'YYYY-MM-DD')
      .add(1, 'day')
      .format('YYYY-MM-DD');

    // category=null 表示查询全部分类，take=null 表示不限制条数
    const news = await this.getAiNewsByDate(targetDate, null, null);

    if (news.length === 0) {
      const emptyContent = `# 🐟 每日摸鱼新闻 · ${reportDate}\n\n> 打工人的互联网摸鱼指南 · 带薪看报，快乐摸鱼\n\n## 🔥 今日摸鱼速报\n\n今天没新闻可摸鱼，早点下班吧\n`;
      const filePath = await this.writeNewsDailyReportMd(
        reportDate,
        emptyContent,
      );
      return {
        date: targetDate,
        reportDate,
        total: 0,
        filePath,
        content: emptyContent,
      };
    }

    // prompt 输入中不传 url，只传 id 以减少 token；生成后再还原链接
    const input = news.map((n, i) => ({
      id: i + 1,
      title_cn: n.title_cn,
      title: n.title,
      category: n.category,
      level: n.level,
    }));
    const idUrlMap = new Map(input.map((n) => [n.id, news[n.id - 1].url]));
    const csvData = this.newsToCsv(input);
    // prompt 中提示：本日报是对昨日（targetDate）新闻的总结，但以今日（reportDate）视角发布
    const prompt = `${AI_NEWS_DAILY_PROMPT}\n\n【重要提示】\n本日报是对昨天（${targetDate}）发生的新闻的总结回顾。报告标题日期使用今日日期（${reportDate}），即"回顾昨日、发布今日"的模式。撰写时可以适当使用"昨天"、"昨日"等表述来描述事件发生时间，让读者明确这是对前一天动态的梳理。\n\n以下是昨天（${targetDate}）的新闻数据（CSV 格式）：\n${csvData}`;
    const respContent = await this.callLLM(prompt);
    // const respContent = await this.callGLM(prompt);

    // 替换日期占位符（使用次日日期作为报告标题日期）
    const content = respContent
      .replace(/^```(?:markdown)?\n?/, '')
      .replace(/\n?```$/, '')
      .trim()
      .replace('{{date}}', reportDate);

    const restoredContent = this.restoreUrlById(content, idUrlMap);

    const filePath = await this.writeNewsDailyReportMd(
      reportDate,
      restoredContent,
    );
    const feishu = new FeishuRobot(this.configService);
    await feishu.set_app_access_token();

    const sfContent = feishu.toFeishuMdFormat(
      `每日摸鱼新闻 · ${reportDate}`,
      restoredContent,
    );

    await feishu.sendToBeanPost(sfContent);

    return {
      date: targetDate,
      reportDate,
      total: news.length,
      filePath,
      content: restoredContent,
    };
  }

  /**
   * 将新闻数据转为 CSV 格式，用于减小 prompt 体积
   *
   * 相比 JSON，省去了每条记录重复的字段名和引号开销，
   * 当新闻条数较多时显著缩减 prompt 长度。
   *
   * @param news 原始新闻数组
   * @returns CSV 格式字符串
   */
  private newsToCsv(
    news: Array<{
      id: number;
      title_cn: string;
      title: string;
      category: string;
      level: number;
    }>,
  ): string {
    const header = 'id,title_cn,title,category,level';
    const rows = news.map((n) => {
      // CSV 转义：字段中的逗号、双引号、换行需要用双引号包裹并转义
      const escapeCsv = (val: string | number) => {
        const s = String(val ?? '');
        if (/[",\n\r]/.test(s)) {
          return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
      };
      return [
        escapeCsv(n.id),
        escapeCsv(n.title_cn),
        escapeCsv(n.title),
        escapeCsv(n.category),
        escapeCsv(n.level),
      ].join(',');
    });
    return [header, ...rows].join('\n');
  }

  /**
   * 将 AI 输出中的链接 ID 占位符替换为真实 URL。
   * 例如：[标题](ID:12) -> [标题](https://example.com)
   */
  private restoreUrlById(
    content: string,
    idUrlMap: Map<number, string>,
  ): string {
    return content.replace(/\((?:id|ID)\s*[:：]\s*(\d+)\)/g, (raw, idText) => {
      const id = Number(idText);
      const url = idUrlMap.get(id);
      return url ? `(${url})` : raw;
    });
  }

  /**
   * 生成 Markdown 格式的 HackNews 技术日报，并写入 output 目录
   * 与摸鱼日报不同，本报告突出 HackNews 的专业性，不含娱乐化表达
   * @param date 报告日期，不传则使用昨天的日期
   * @returns 包含文件路径和报告内容的对象
   */
  async generateHackNewsDailyReportMd(date?: string) {
    const targetDate = date || moment().subtract(1, 'day').format('YYYY-MM-DD');
    // 报告标题使用次日日期：今天生成的是对昨天新闻的总结，呈现为"明日期"的日报
    const reportDate = moment(targetDate, 'YYYY-MM-DD')
      .add(1, 'day')
      .format('YYYY-MM-DD');

    // category=null 表示查询全部分类，take=null 表示不限制条数
    const news = await this.getAiNewsByDate(targetDate, null, null);

    if (news.length === 0) {
      const emptyContent = `# 📰 HackNews 技术日报 · ${reportDate}\n\n> 每日 HackerNews 热门精选 · 为开发者筛选值得关注的动态\n\n## 🔥 今日速报\n\n今天暂无新闻内容\n`;
      const filePath = await this.writeHackNewsDailyReportMd(
        reportDate,
        emptyContent,
      );
      return {
        date: targetDate,
        reportDate,
        total: 0,
        filePath,
        content: emptyContent,
      };
    }

    // prompt 输入中不传 url，只传 id 以减少 token；生成后再还原链接
    const input = news.map((n, i) => ({
      id: i + 1,
      title_cn: n.title_cn,
      title: n.title,
      category: n.category,
      level: n.level,
    }));
    const idUrlMap = new Map(input.map((n) => [n.id, news[n.id - 1].url]));
    // 转为 CSV 格式以减小 prompt 体积
    const csvData = this.newsToCsv(input);
    // prompt 中提示：本日报是对昨日（targetDate）新闻的总结，但以今日（reportDate）视角发布
    const prompt = `${HACKNEWS_DAILY_REPORT_PROMPT}\n\n【重要提示】\n本日报是对昨天（${targetDate}）发生的新闻的总结回顾。报告标题日期使用今日日期（${reportDate}），即"回顾昨日、发布今日"的模式。撰写时可以适当使用"昨天"、"昨日"等表述来描述事件发生时间，让读者明确这是对前一天动态的梳理。\n\n以下是昨天（${targetDate}）的新闻数据（CSV 格式）：\n${csvData}`;

    // const respContent = await this.callGLM(prompt);

    const respContent = await this.callDeepSeek(prompt);

    // 替换日期占位符（使用次日日期作为报告标题日期）
    const content = respContent
      .replace(/^```(?:markdown)?\n?/, '')
      .replace(/\n?```$/, '')
      .trim()
      .replace('{{date}}', reportDate);

    const restoredContent = this.restoreUrlById(content, idUrlMap);

    // const filePath = await this.writeHackNewsDailyReportMd(
    //   reportDate,
    //   restoredContent,
    // );

    const feishu = new FeishuRobot(this.configService);
    await feishu.set_app_access_token();

    const sfContent = feishu.toFeishuMdFormat(
      `HackNews 技术日报 · ${reportDate}`,
      restoredContent,
    );

    // await feishu.sendToBeanPost(sfContent);
    await feishu.sendToCompanyPost(sfContent);

    return {
      date: targetDate,
      reportDate,
      total: news.length,
      filePath: null,
      content: restoredContent,
    };
  }

  /**
   * 将 HackNews 技术日报写入 output/ai_daily_reports/ 目录
   * 文件名使用 hacknews-daily-report 前缀，与其他报告区分
   */
  private async writeHackNewsDailyReportMd(
    date: string,
    content: string,
  ): Promise<string> {
    const dir = path.join(process.cwd(), 'output', 'ai_daily_reports');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `hacknews-daily-report-${date}.md`);
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log(`HackNews 技术日报已写入: ${filePath}`);
    return filePath;
  }

  /**
   * 将全量新闻 Markdown 报告写入 output/ai_daily_reports/ 目录
   * 文件名使用 news-daily-report 前缀，与 AI 专用报告区分
   */
  private async writeNewsDailyReportMd(
    date: string,
    content: string,
  ): Promise<string> {
    const dir = path.join(process.cwd(), 'output', 'ai_daily_reports');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `news-daily-report-${date}.md`);
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log(`每日摸鱼新闻已写入: ${filePath}`);
    return filePath;
  }

  /**
   * 将 Markdown 报告写入 output/ai_daily_reports/ 目录
   */
  private async writeDailyReportMd(
    date: string,
    content: string,
  ): Promise<string> {
    const dir = path.join(process.cwd(), 'output', 'ai_daily_reports');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `ai-daily-report-${date}.md`);
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log(`AI 日报已写入: ${filePath}`);
    return filePath;
  }

  async syncEs() {
    const records = [
      {
        title: 'Science Needs Neurodiversity – Science',
        url: 'https://www.science.org/doi/10.1126/science.adq0060',
        time: '2024-04-30',
        title_cn: '科学需要神经多样性 - 科学',
      },
    ];
    return records;
  }

  async getHackNewsContent(category) {
    const news = await this.prisma.hackNews.findMany({
      where: {
        createdAt: {
          gte: moment().subtract(1, 'day').startOf('day').toDate(),
        },
        category,
        level: {
          in: [4, 5],
        },
        url: {
          not: null,
        },
        subTitle: null,
      },
      take: 50,
    });

    const content = this.hackNewsToFeishuFormat([
      {
        title: category,
        data: news,
      },
    ]);
    return content;
  }

  async getHackNewsContentDaily(category) {
    const news = await this.prisma.hackNews.findMany({
      select: {
        title_cn: true,
        url: true,
      },
      where: {
        createdAt: {
          gte: moment().subtract(1, 'day').startOf('day').toDate(),
        },
        category,
        url: {
          not: null,
        },
        subTitle: null,
      },
      take: 50,
      orderBy: { level: 'desc' },
    });

    news.map((n: any) => {
      n.title = n.title_cn;
      delete n.title_cn;
    });
    return news;
  }

  hackNewsToFeishuFormat(channels) {
    const content: any = [];
    for (const channel of channels) {
      const { title, data } = channel;
      if (data.length === 0) {
        continue;
      }
      content.push([{ tag: 'text', text: title }]);

      for (const i in data) {
        const a = data[i];
        content.push([
          { tag: 'a', href: a.url, text: `${parseInt(i) + 1}.${a.title_cn}` },
        ]);
      }
    }
    const yesterday = moment().subtract(1, 'day').format('YYYY-MM-DD');
    const postContent = {
      zh_cn: {
        title: `Hack news for developers（${yesterday}）`,
        content,
      },
    };
    return postContent;
  }

  async genSubCategories() {
    // const categories = Object.values(HACKNEWS_CATEGORY);
    const categories = [HACKNEWS_CATEGORY.AI_APPLICATION];
    const PAGE_SIZE = 1000;

    const outputDir = path.join(
      process.cwd(),
      'output',
      'hacknews_subcategories',
    );

    fs.mkdirSync(outputDir, { recursive: true });
    console.log(`结果将写入目录: ${outputDir}`);

    const jumpCate = [];

    for (const category of categories) {
      if (jumpCate.includes(category)) {
        console.log(`跳过分类: ${category}`);
        continue;
      }
      console.log(`\n正在处理分类: ${category}`);

      const safeFileName = category.replace(/[\\/\s]/g, '_') + '.jsonl';
      const outputFile = path.join(outputDir, safeFileName);

      let skip = 0;
      let pageIndex = 1;
      let hasMore = true;

      const count = await this.prisma.hackNews.count({
        where: {
          category,
          title_cn: { not: null },
        },
      });
      console.log(`  分类 [${category}] 共 ${count} 条记录`);

      let processedCount = 0;
      while (hasMore) {
        // if (pageIndex === 2) {
        //   break; // 测试时只处理前两页
        // }
        const records = await this.prisma.hackNews.findMany({
          select: { title_cn: true },
          where: {
            category,
            title_cn: { not: null },
          },
          orderBy: { id: 'desc' },
          skip,
          take: PAGE_SIZE,
        });
        console.log(
          `  已处理 ${processedCount} 条，当前页 ${pageIndex}，本页 ${records.length} 条`,
        );
        processedCount += records.length;
        if (records.length === 0) {
          if (pageIndex === 1) {
            console.log(`  分类 [${category}] 暂无数据，跳过`);
          }
          hasMore = false;
          break;
        }

        console.log(
          `  第 ${pageIndex} 页，共 ${records.length} 条，正在调用 ${this.llmType} 分析...`,
        );

        const titles = records.map((r) => r.title_cn);
        const prompt =
          GEN_SUBCATEGORIES_PROMPT.replace('{{category}}', category) +
          JSON.stringify(titles);

        try {
          const respContent = await this.callLLM(prompt);

          const cleaned = respContent
            .replace(/^```(?:json)?\n?/, '')
            .replace(/\n?```$/, '')
            .trim();

          const subCates = JSON.parse(cleaned);

          subCates.page = pageIndex;

          console.log(
            `  分析完成，归纳出 ${subCates.sub_categories?.length ?? 0} 个子分类：`,
          );
          for (const sc of subCates.sub_categories ?? []) {
            console.log(`    - ${sc.name}：${sc.description}`);
          }

          fs.appendFileSync(
            outputFile,
            JSON.stringify(subCates) + '\n',
            'utf-8',
          );
          console.log(`  已追加写入文件（第 ${pageIndex} 页）`);
        } catch (error) {
          console.error(
            `  分类 [${category}] 第 ${pageIndex} 页分析失败:`,
            error.message,
          );
          const errorEntry = {
            category,
            page: pageIndex,
            error: error.message,
          };
          fs.appendFileSync(
            outputFile,
            JSON.stringify(errorEntry) + '\n',
            'utf-8',
          );
        }

        hasMore = records.length === PAGE_SIZE;
        skip += PAGE_SIZE;
        pageIndex++;
      }
    }

    console.log(
      `\n\n========== 全部分类处理完成，结果已写入 ${outputDir} ==========`,
    );
  }

  async refineSubCategories(minTargetCount = 5, maxTargetCount = 8) {
    const inputDir = path.join(
      process.cwd(),
      'output',
      'hacknews_subcategories',
    );
    const outputDir = path.join(
      process.cwd(),
      'output',
      'hacknews_subcategories_refined',
    );
    fs.mkdirSync(outputDir, { recursive: true });

    const files = fs.readdirSync(inputDir).filter((f) => f.endsWith('.jsonl'));

    console.log(
      `共发现 ${files.length} 个分类文件，子分类数量范围：${minTargetCount}～${maxTargetCount}\n`,
    );

    for (const file of files) {
      // 从文件名还原大分类名称（___→ /，_ → 空格）
      const category = file
        .replace(/\.jsonl$/, '')
        .replace(/___/g, ' / ')
        .replace(/_/g, ' ');

      console.log(`正在精炼分类：${category}`);

      const filePath = path.join(inputDir, file);
      const lines = fs
        .readFileSync(filePath, 'utf-8')
        .split('\n')
        .filter((l) => l.trim());

      // 收集所有子分类（含重复）
      const allSubCates: string[] = [];
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (Array.isArray(parsed)) {
            allSubCates.push(...parsed.filter((s) => typeof s === 'string'));
          }
        } catch {
          // 跳过解析失败的行
        }
      }

      if (allSubCates.length === 0) {
        console.log(`  [${category}] 无有效子分类，跳过\n`);
        continue;
      }

      console.log(`  原始子分类共 ${allSubCates.length} 条（含重复）`);

      const prompt =
        REFINE_SUBCATEGORIES_PROMPT.replace(/{{category}}/g, category)
          .replace(/{{minTargetCount}}/g, String(minTargetCount))
          .replace(/{{maxTargetCount}}/g, String(maxTargetCount)) +
        JSON.stringify(allSubCates);

      try {
        const respContent = await this.callLLM(prompt);

        const cleaned = respContent
          .replace(/^```(?:json)?\n?/, '')
          .replace(/\n?```$/, '')
          .trim();

        const refined: string[] = JSON.parse(cleaned);
        console.log(
          `  精炼后子分类（${refined.length} 个）：${refined.join('、')}`,
        );

        const outFile = path.join(outputDir, file.replace(/\.jsonl$/, '.json'));
        fs.writeFileSync(
          outFile,
          JSON.stringify({ category, subCategories: refined }, null, 2),
          'utf-8',
        );
        console.log(`  已写入：${outFile}\n`);
      } catch (error) {
        console.error(`  [${category}] 精炼失败：${error.message}\n`);
      }
    }

    console.log(`\n========== 精炼完成，结果已写入 ${outputDir} ==========`);
  }

  async crawlInitHacknews() {
    const ids = await this.getNewStories2();
    await this.initHacknews(ids);
  }

  async initHacknews(ids: any[]) {
    await this.transRecords(ids);
    await this.cateRecords(ids);
  }

  async initLastHacknews() {
    // 从 db 里面获取刚才那一个小时抓取的 hacknews 的 ids
    const oneHourAgo = moment().subtract(1, 'hour').toDate();
    const records = await this.prisma.hackNews.findMany({
      where: {
        createdAt: {
          gte: oneHourAgo,
        },
      },
      select: { id: true },
      orderBy: {
        id: 'desc',
      },
    });
    const ids = records.map((r) => r.id);
    console.log(`最近一小时抓取的记录数：${ids.length}`);
    await this.prisma.hackNews.updateMany({
      where: {
        id: {
          in: ids,
        },
      },
      data: {
        state: recordStatus.PENDING,
      },
    });
    await this.initHacknews(ids);
  }
}
