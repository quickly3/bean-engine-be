import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import axios from 'axios';
import _ from 'lodash';
import {
  DeepSeekSearchOptions,
  DeepSeekSearchResponse,
  DeepSeekFetchOptions,
  DeepSeekFetchResponse,
} from './ds.interface';

const modelMap = {
  flash: 'deepseek-v4-flash',
  pro: 'deepseek-v4-pro',
};

interface TokenUsageEntry {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

@Injectable()
export class DeepSeekService {
  private readonly logger = new Logger(DeepSeekService.name);

  public openai: OpenAI;

  /** 带 label 的 LLM 调用累计的 token 用量，用于统计一次流程的总消耗 */
  private tokenUsage = new Map<string, TokenUsageEntry>();

  constructor(private readonly configService: ConfigService) {
    const dsKey = this.configService.get<string>('deepseek.DS_KEY');
    const dsUrl = this.configService.get<string>('deepseek.DS_URL');

    this.openai = new OpenAI({
      baseURL: dsUrl,
      apiKey: dsKey,
    });
  }

  async completion(options) {
    const { message, type } = options;

    const model = type ? modelMap[type] : modelMap.flash;

    const messages: any = [
      {
        role: 'user',
        content: message,
      },
    ];

    return await this.openai.chat.completions.create({
      messages,
      model,
      reasoning_effort: 'high',
      stream: false,
    });
  }

  async chat(options) {
    const resp = await this.completion(options);
    return _.get(resp, 'choices[0].message.content', '');
  }

  /**
   * 支持 system prompt 的对话方法。
   * @param options.system - 系统提示词
   * @param options.message - 用户消息
   * @param options.type - 模型类型（flash / pro）
   */
  async chatWithSystem(options: {
    system: string;
    message: string;
    type?: 'flash' | 'pro';
    thinking?: { type: 'disabled' | 'enabled' };
    /** 用途标识，传入后打印该次调用的 token 用量并计入流程汇总 */
    label?: string;
  }): Promise<string> {
    const { system, message, type, thinking, label } = options;

    const model = type ? modelMap[type] : modelMap.flash;

    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: 'system', content: system },
      { role: 'user', content: message },
    ];

    const _options: any = {
      messages,
      model,
      stream: false,
      thinking: { type: 'disabled' },
    };

    if (thinking) {
      delete _options.thinking;
    }

    const resp = await this.openai.chat.completions.create(_options);

    const content = _.get(resp, 'choices[0].message.content', '');

    this.recordTokenUsage(label, _.get(resp, 'usage'));

    return content;
  }

  /**
   * 记录并打印单次 LLM 调用的 token 用量（仅带 label 的调用计入统计）
   */
  private recordTokenUsage(label: string | undefined, usage: unknown): void {
    if (!label) {
      return;
    }
    const promptTokens = Number(_.get(usage, 'prompt_tokens')) || 0;
    const completionTokens = Number(_.get(usage, 'completion_tokens')) || 0;
    const reasoningTokens =
      Number(_.get(usage, 'completion_tokens_details.reasoning_tokens')) || 0;
    const totalTokens =
      Number(_.get(usage, 'total_tokens')) || promptTokens + completionTokens;

    this.logger.log(
      `[AI Token] ${label}：输入 ${promptTokens}，输出 ${completionTokens}（含思考 ${reasoningTokens}），合计 ${totalTokens} tokens`,
    );

    const entry =
      this.tokenUsage.get(label) ||
      ({ calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 } as TokenUsageEntry);
    entry.calls += 1;
    entry.promptTokens += promptTokens;
    entry.completionTokens += completionTokens;
    entry.totalTokens += totalTokens;
    this.tokenUsage.set(label, entry);
  }

  /** 清空 token 用量统计（通常在开始一次流程前调用） */
  resetTokenUsage(): void {
    this.tokenUsage.clear();
  }

  /**
   * 汇总并清空 token 用量统计；没有记录时返回 null
   */
  consumeTokenUsage(): {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    detail: string[];
  } | null {
    if (this.tokenUsage.size === 0) {
      return null;
    }

    const detail: string[] = [];
    let calls = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;
    for (const [label, entry] of this.tokenUsage) {
      calls += entry.calls;
      promptTokens += entry.promptTokens;
      completionTokens += entry.completionTokens;
      totalTokens += entry.totalTokens;
      detail.push(
        `${label}（${entry.calls} 次）：输入 ${entry.promptTokens}，输出 ${entry.completionTokens}，合计 ${entry.totalTokens}`,
      );
    }
    this.tokenUsage.clear();

    return { calls, promptTokens, completionTokens, totalTokens, detail };
  }

  // ==================== 网页搜索与抓取（Search & Fetch）====================
  // 文档: https://api-docs.deepseek.com/guides/search
  // Search / Fetch 为独立 API，按成功请求次数计费，与 chat completions 分开。

  private get dsKey(): string {
    return this.configService.get<string>('deepseek.DS_KEY') || '';
  }

  /** Search/Fetch 接口固定挂在 /v1/tools 下，兼容 DS_URL 以 /v1 结尾的配置 */
  private get toolsBaseUrl(): string {
    const dsUrl =
      this.configService.get<string>('deepseek.DS_URL') ||
      'https://api.deepseek.com';
    return dsUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  }

  private async toolsRequest<T>(
    path: string,
    data: Record<string, unknown>,
    timeout = 30_000,
  ): Promise<T> {
    try {
      const resp = await axios.post<T>(`${this.toolsBaseUrl}${path}`, data, {
        headers: {
          Authorization: `Bearer ${this.dsKey}`,
          'Content-Type': 'application/json',
        },
        timeout,
      });
      return resp.data;
    } catch (err) {
      const status = _.get(err, 'response.status', 500);
      const message = _.get(
        err,
        'response.data.error.message',
        _.get(err, 'message', 'unknown error'),
      );
      throw new HttpException(`DeepSeek ${path} 请求失败: ${message}`, status);
    }
  }

  /**
   * 网页搜索：调用 DeepSeek 自研搜索引擎，返回结构化搜索结果。
   * 计费：每 1000 次成功请求 5 元；空结果不计费。QPS 上限 100。
   */
  async search(
    options: DeepSeekSearchOptions,
  ): Promise<DeepSeekSearchResponse> {
    return this.toolsRequest<DeepSeekSearchResponse>('/v1/tools/search', {
      ...options,
    });
  }

  /**
   * 网页抓取：抓取单个网页并返回 Markdown 内容。
   * 计费：每 1000 次成功请求 5 元。QPS 上限 25（另有单域名限额）。
   */
  async fetchPage(
    options: DeepSeekFetchOptions,
  ): Promise<DeepSeekFetchResponse> {
    return this.toolsRequest<DeepSeekFetchResponse>(
      '/v1/tools/fetch',
      { url: options.url },
      60_000,
    );
  }
}
