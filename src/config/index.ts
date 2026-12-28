import * as dotenv from 'dotenv';
import * as os from 'os';
import * as path from 'path';
dotenv.config();

const parsePositiveFloat = (
  raw: string | undefined,
  fallback: number,
): number => {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const normalizeTtsProvider = (
  raw: string | undefined,
): 'kokoro' | 'edge_tts' => {
  const value = (raw || 'kokoro').trim().toLowerCase();
  if (value === 'kokoro') {
    return 'kokoro';
  }
  if (value === 'edge_tts' || value === 'edge-tts' || value === 'edge') {
    return 'edge_tts';
  }
  throw new Error(
    `不支持的 VIDEO_TTS_PROVIDER="${raw}"，可选值：kokoro / edge_tts`,
  );
};

export default () => {
  const nodeEnv: string = process.env.NODE_ENV || 'local';
  const ttsProvider = normalizeTtsProvider(process.env.VIDEO_TTS_PROVIDER);
  const kokoroCacheRoot = path.join(os.homedir(), '.cache', 'kokoro');
  const videoVoice =
    ttsProvider === 'kokoro'
      ? process.env.VIDEO_KOKORO_VOICE || process.env.VIDEO_VOICE || 'zf_044'
      : process.env.VIDEO_EDGE_VOICE ||
        process.env.VIDEO_VOICE ||
        'zh-CN-XiaoxiaoNeural';
  const videoFallbackVoice =
    ttsProvider === 'kokoro'
      ? process.env.VIDEO_KOKORO_FALLBACK_VOICE ||
        process.env.VIDEO_FALLBACK_VOICE ||
        'zf_001'
      : process.env.VIDEO_EDGE_FALLBACK_VOICE ||
        process.env.VIDEO_FALLBACK_VOICE ||
        'zh-CN-XiaoyiNeural';

  const feUrl = process.env.FE_URL;
  return {
    debug: process.env.DEBUG === 'true',
    env: nodeEnv,
    nodeEnv,
    feUrl: feUrl,
    port: parseInt(process.env.PORT, 10) || 3001,
    es: {
      node: process.env.ES_HOST,
    },
    neo4j: {
      scheme: process.env.NEO4J_SCHEME,
      host: process.env.NEO4J_HOST,
      port: process.env.NEO4J_PORT,
      username: process.env.NEO4J_USERNAME,
      password: process.env.NEO4J_PASSWORD,
      database: process.env.NEO4J_DATABASE,
    },
    feishu: {
      FS_APP_ID: process.env.FS_APP_ID,
      FS_APP_SECRET: process.env.FS_APP_SECRET,
      FS_ROBOT_UNION_ID: process.env.FS_ROBOT_UNION_ID,
    },
    feishu2: {
      FS_APP_ID: process.env.FS_APP_ID_2,
      FS_APP_SECRET: process.env.FS_APP_SECRET_2,
      FS_ROBOT_UNION_ID: process.env.FS_ROBOT_UNION_ID_2,
    },
    openai: {
      GPT_KEY: process.env.GPT_KEY,
      ENV: process.env.GPT_ENV,
      GPT_PROXY: process.env.GPT_PROXY,
    },
    google: {
      geminiKey: process.env.GEMINI_KEY,
    },
    deepseek: {
      DS_KEY: process.env.DS_KEY,
      DS_URL: process.env.DS_URL,
      TAVILY_KEY: process.env.TAVILY_KEY,
    },
    ARK: {
      ARK_KEY: process.env.ARK_KEY,
      ARK_URL: process.env.ARK_URL,
    },
    minimax: {
      apiKey: process.env.MINIMAX_API_KEY,
      model: process.env.MINIMAX_MODEL,
      baseApiUrl: process.env.MINIMAX_BASE_API_URL,
      apiUrl: process.env.MINIMAX_API_URL,
    },
    github: {
      GITHUB_TOKEN: process.env.GITHUB_TOKEN,
    },
    jwt: {
      secret: process.env.JWT_SECRET || 'bean-engine-jwt-secret',
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    },
    video: {
      python: process.env.VIDEO_PYTHON || 'python',
      ttsProvider,
      voice: videoVoice,
      fallbackVoice: videoFallbackVoice,
      rate: process.env.VIDEO_TTS_RATE || '+0%',
      kokoroPython:
        process.env.VIDEO_KOKORO_PYTHON || process.env.VIDEO_PYTHON || 'python',
      kokoroDepsPath:
        process.env.VIDEO_KOKORO_DEPS_PATH ||
        path.join(kokoroCacheRoot, 'deps'),
      kokoroModelDir:
        process.env.VIDEO_KOKORO_MODEL_DIR ||
        path.join(kokoroCacheRoot, 'Kokoro-82M-v1.1-zh'),
      kokoroDevice: process.env.VIDEO_KOKORO_DEVICE || 'cpu',
      kokoroSpeed: parsePositiveFloat(process.env.VIDEO_KOKORO_SPEED, 1),
      chromiumExecutable: process.env.VIDEO_CHROMIUM_EXECUTABLE,
      headless: process.env.VIDEO_HEADLESS !== 'false',
      sceneDelayMs: parseInt(process.env.VIDEO_SCENE_DELAY_MS, 10) || 800,
      concurrency: parseInt(process.env.VIDEO_CONCURRENCY, 10) || 4,
      subtitleTailMs: parseInt(process.env.VIDEO_SUBTITLE_TAIL_MS, 10) || 150,
      modelType: process.env.VIDEO_MODEL_TYPE || 'flash',
      frameTheme: process.env.VIDEO_FRAME_THEME || 'hn-newsprint',
      bgmPath: process.env.VIDEO_BGM_PATH || 'assets/audio/news-bgm.mp3',
      bgmVolume:
        process.env.VIDEO_BGM_VOLUME !== undefined &&
        Number.isFinite(Number(process.env.VIDEO_BGM_VOLUME))
          ? Number(process.env.VIDEO_BGM_VOLUME)
          : 0.17,
      voiceVolume:
        process.env.VIDEO_VOICE_VOLUME !== undefined &&
        Number.isFinite(Number(process.env.VIDEO_VOICE_VOLUME))
          ? Number(process.env.VIDEO_VOICE_VOLUME)
          : 0.75,
    },
    HTTPS_PROXY: process.env.HTTPS_PROXY,
  };
};
