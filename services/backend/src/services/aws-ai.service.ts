import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { TranslateClient, TranslateTextCommand } from '@aws-sdk/client-translate';
import { env, isTestingValue } from '../config/env';
import { ServiceUnavailableError } from '../utils/errors.util';
import { logger } from '../utils/logger.util';

export interface SupportedLanguage {
  code: string;
  label: string;
  native_label: string;
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: 'en', label: 'English', native_label: 'English' },
  { code: 'am', label: 'Amharic', native_label: 'አማርኛ' },
  { code: 'so', label: 'Somali', native_label: 'Soomaali' },
  { code: 'sw', label: 'Swahili', native_label: 'Kiswahili' },
  { code: 'ar', label: 'Arabic', native_label: 'العربية' },
  { code: 'fr', label: 'French', native_label: 'Français' },
];

function getAwsClientConfig(): {
  region: string;
  credentials?: { accessKeyId: string; secretAccessKey: string };
} {
  const region = !isTestingValue(env.AWS_REGION) ? env.AWS_REGION : 'eu-north-1';
  if (!isTestingValue(env.AWS_ACCESS_KEY_ID) && !isTestingValue(env.AWS_SECRET_ACCESS_KEY)) {
    return {
      region,
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
    };
  }
  // Falls back cleanly to EC2 IAM Instance Role credentials on AWS
  return { region };
}

let translateClient: TranslateClient | null = null;
let snsClient: SNSClient | null = null;

function getTranslateClient(): TranslateClient {
  if (!translateClient) {
    translateClient = new TranslateClient(getAwsClientConfig());
  }
  return translateClient;
}

function getSnsClient(): SNSClient {
  if (!snsClient) {
    snsClient = new SNSClient(getAwsClientConfig());
  }
  return snsClient;
}

export type TranslationProvider = 'amazon-translate' | 'mymemory-fallback';

const MYMEMORY_API_URL = 'https://api.mymemory.translated.net/get';
const MYMEMORY_MAX_CHUNK_CHARS = 400;
const MYMEMORY_TIMEOUT_MS = 8000;
const MYMEMORY_BATCH_SIZE = 3;
const TRANSLATION_CACHE_MAX = 200;

const translationCache = new Map<
  string,
  { translated_text: string; source_language: string; provider: TranslationProvider }
>();

function getCachedTranslation(
  key: string,
): { translated_text: string; source_language: string; provider: TranslationProvider } | undefined {
  return translationCache.get(key);
}

function setCachedTranslation(
  key: string,
  value: { translated_text: string; source_language: string; provider: TranslationProvider },
): void {
  if (translationCache.size >= TRANSLATION_CACHE_MAX) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) translationCache.delete(oldestKey);
  }
  translationCache.set(key, value);
}

export function clearTranslationCache(): void {
  translationCache.clear();
}

export function splitTextForMyMemory(text: string, maxChars = MYMEMORY_MAX_CHUNK_CHARS): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  const paragraphs = normalized.split(/\n+/);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (trimmed.length <= maxChars) {
      chunks.push(trimmed);
      continue;
    }

    const sentences = trimmed.split(/(?<=[.!?])\s+/);
    let current = '';
    for (const sentence of sentences) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        if (sentence.length <= maxChars) {
          current = sentence;
        } else {
          // Hard split very long unbroken sentences on spaces
          const words = sentence.split(/\s+/);
          let wordBuf = '';
          for (const word of words) {
            const next = wordBuf ? `${wordBuf} ${word}` : word;
            if (next.length <= maxChars) {
              wordBuf = next;
            } else {
              if (wordBuf) chunks.push(wordBuf);
              wordBuf = word.length <= maxChars ? word : word.slice(0, maxChars);
            }
          }
          current = wordBuf;
        }
      }
    }
    if (current) chunks.push(current);
  }

  return chunks;
}

async function translateChunkWithMyMemory(
  chunk: string,
  source: string,
  target: string,
): Promise<string> {
  const langPair = `${source}|${target}`;
  const url = new URL(MYMEMORY_API_URL);
  url.searchParams.set('q', chunk);
  url.searchParams.set('langpair', langPair);
  const contactEmail = process.env.TRANSLATE_FALLBACK_EMAIL?.trim();
  if (contactEmail) {
    url.searchParams.set('de', contactEmail);
  }

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(MYMEMORY_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`MyMemory HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    responseStatus?: number | string;
    quotaFinished?: boolean;
    responseData?: { translatedText?: string };
    responseDetails?: string;
  };
  const status = Number(data.responseStatus ?? 0);
  const translated = data.responseData?.translatedText?.trim();

  if (data.quotaFinished) {
    throw new Error('MyMemory daily quota exceeded');
  }
  if (status !== 200 || !translated || /^MYMEMORY WARNING/i.test(translated)) {
    throw new Error(data.responseDetails || `MyMemory error status ${status}`);
  }
  return translated;
}

async function translateWithMyMemoryFallback(params: {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
}): Promise<{ translated_text: string; source_language: string }> {
  const source =
    !params.sourceLanguage || params.sourceLanguage === 'auto'
      ? 'en'
      : params.sourceLanguage.toLowerCase();
  const target = params.targetLanguage.toLowerCase();

  // Preserve paragraph/line structure when translating multi-line diagnosis/markdown
  const lines = params.text.slice(0, 4500).split('\n');
  const workItems: Array<{ lineIdx: number; chunks: string[] }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    workItems.push({ lineIdx: i, chunks: splitTextForMyMemory(trimmed) });
  }

  // Flatten chunks for bounded parallel batches
  const flat: Array<{ lineIdx: number; chunkIdx: number; text: string }> = [];
  for (const item of workItems) {
    item.chunks.forEach((chunkText, chunkIdx) => {
      flat.push({ lineIdx: item.lineIdx, chunkIdx, text: chunkText });
    });
  }

  const translatedByLine = new Map<number, string[]>();
  for (let start = 0; start < flat.length; start += MYMEMORY_BATCH_SIZE) {
    const batch = flat.slice(start, start + MYMEMORY_BATCH_SIZE);
    const results = await Promise.all(
      batch.map((entry) => translateChunkWithMyMemory(entry.text, source, target)),
    );
    batch.forEach((entry, offset) => {
      const bucket = translatedByLine.get(entry.lineIdx) ?? [];
      bucket[entry.chunkIdx] = results[offset];
      translatedByLine.set(entry.lineIdx, bucket);
    });
  }

  const outLines = lines.map((rawLine, idx) => {
    const translatedChunks = translatedByLine.get(idx);
    if (!translatedChunks) return rawLine;
    // Preserve leading bullet/markdown marker spacing when possible
    const leadingMatch = rawLine.match(/^(\s*(?:[-*]|\d+\.|#{1,3})\s+)/);
    const joined = translatedChunks.join(' ').trim();
    if (leadingMatch && !/^(\s*(?:[-*]|\d+\.|#{1,3})\s+)/.test(joined)) {
      return `${leadingMatch[1]}${joined.replace(/^[-*]\s*/, '')}`;
    }
    return joined;
  });

  return {
    translated_text: outLines.join('\n').trim(),
    source_language: source,
  };
}

export async function translateText(params: {
  text: string;
  sourceLanguage?: string;
  targetLanguage: string;
}): Promise<{
  translated_text: string;
  source_language: string;
  target_language: string;
  provider: TranslationProvider;
}> {
  const source = params.sourceLanguage?.trim() || 'auto';
  const target = params.targetLanguage.trim().toLowerCase();

  if (source === target || (target === 'en' && source === 'en')) {
    return {
      translated_text: params.text,
      source_language: source === 'auto' ? 'en' : source,
      target_language: target,
      provider: 'amazon-translate',
    };
  }

  const cacheKey = `${source}|${target}|${params.text.slice(0, 9500)}`;
  const cached = getCachedTranslation(cacheKey);
  if (cached) {
    return {
      ...cached,
      target_language: target,
    };
  }

  try {
    const out = await getTranslateClient().send(
      new TranslateTextCommand({
        Text: params.text.slice(0, 9500),
        SourceLanguageCode: source,
        TargetLanguageCode: target,
      }),
    );

    if (!out.TranslatedText) {
      throw new Error('Empty response from Amazon Translate');
    }

    const result = {
      translated_text: out.TranslatedText,
      source_language: out.SourceLanguageCode ?? source,
      target_language: out.TargetLanguageCode ?? target,
      provider: 'amazon-translate' as const,
    };
    setCachedTranslation(cacheKey, {
      translated_text: result.translated_text,
      source_language: result.source_language,
      provider: result.provider,
    });
    return result;
  } catch (awsErr) {
    logger.warn(
      { err: awsErr, target },
      'Amazon Translate unavailable; attempting MyMemory fallback',
    );
    try {
      const fallback = await translateWithMyMemoryFallback({
        text: params.text,
        sourceLanguage: source,
        targetLanguage: target,
      });
      if (!fallback.translated_text) {
        throw new Error('Empty response from MyMemory fallback');
      }
      const result = {
        translated_text: fallback.translated_text,
        source_language: fallback.source_language,
        target_language: target,
        provider: 'mymemory-fallback' as const,
      };
      setCachedTranslation(cacheKey, {
        translated_text: result.translated_text,
        source_language: result.source_language,
        provider: result.provider,
      });
      logger.info(
        { event: 'TRANSLATE_FALLBACK_USED', target, provider: 'mymemory-fallback' },
        'Served translation via MyMemory fallback',
      );
      return result;
    } catch (fallbackErr) {
      logger.warn({ err: fallbackErr, target }, 'MyMemory translation fallback also failed');
      throw new ServiceUnavailableError(
        'Translation service is temporarily unavailable. Amazon Translate was blocked by account policy and fallback failed.',
        'TRANSLATE_UNAVAILABLE',
      );
    }
  }
}

export async function publishAlertBestEffort(params: {
  subject: string;
  message: string;
  attributes?: Record<string, string>;
}): Promise<boolean> {
  const topicArn = env.SNS_ALERTS_TOPIC_ARN;
  if (!topicArn || isTestingValue(topicArn)) {
    return false;
  }

  try {
    const messageAttributes = params.attributes
      ? Object.fromEntries(
          Object.entries(params.attributes).map(([key, value]) => [
            key,
            { DataType: 'String', StringValue: value },
          ]),
        )
      : undefined;

    await getSnsClient().send(
      new PublishCommand({
        TopicArn: topicArn,
        Subject: params.subject.slice(0, 99),
        Message: params.message,
        MessageAttributes: messageAttributes,
      }),
    );
    logger.info({ event: 'SNS_ALERT_PUBLISHED', subject: params.subject }, 'Published alert to Amazon SNS');
    return true;
  } catch (err) {
    logger.warn({ err, subject: params.subject }, 'Best-effort SNS publish failed');
    return false;
  }
}
