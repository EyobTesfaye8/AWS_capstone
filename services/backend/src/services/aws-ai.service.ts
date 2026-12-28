import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { TranslateClient, TranslateTextCommand } from '@aws-sdk/client-translate';
import { env, isTestingValue } from '../config/env';
import { ServiceUnavailableError, UnprocessableEntityError } from '../utils/errors.util';
import { logger } from '../utils/logger.util';

export interface SupportedLanguage {
  code: string;
  label: string;
  native_label: string;
  tts_supported: boolean;
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: 'en', label: 'English', native_label: 'English', tts_supported: true },
  { code: 'am', label: 'Amharic', native_label: 'አማርኛ', tts_supported: false },
  { code: 'so', label: 'Somali', native_label: 'Soomaali', tts_supported: false },
  { code: 'sw', label: 'Swahili', native_label: 'Kiswahili', tts_supported: false },
  { code: 'ar', label: 'Arabic', native_label: 'العربية', tts_supported: true },
  { code: 'fr', label: 'French', native_label: 'Français', tts_supported: true },
];

const POLLY_VOICES: Record<string, { voiceId: 'Joanna' | 'Zeina' | 'Lea'; engine: 'neural' | 'standard' }> = {
  en: { voiceId: 'Joanna', engine: 'neural' },
  ar: { voiceId: 'Zeina', engine: 'standard' },
  fr: { voiceId: 'Lea', engine: 'neural' },
};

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
let pollyClient: PollyClient | null = null;
let snsClient: SNSClient | null = null;

function getTranslateClient(): TranslateClient {
  if (!translateClient) {
    translateClient = new TranslateClient(getAwsClientConfig());
  }
  return translateClient;
}

function getPollyClient(): PollyClient {
  if (!pollyClient) {
    pollyClient = new PollyClient(getAwsClientConfig());
  }
  return pollyClient;
}

function getSnsClient(): SNSClient {
  if (!snsClient) {
    snsClient = new SNSClient(getAwsClientConfig());
  }
  return snsClient;
}

export async function translateText(params: {
  text: string;
  sourceLanguage?: string;
  targetLanguage: string;
}): Promise<{
  translated_text: string;
  source_language: string;
  target_language: string;
  provider: 'amazon-translate';
}> {
  const source = params.sourceLanguage?.trim() || 'auto';
  const target = params.targetLanguage.trim().toLowerCase();

  if (source === target || target === 'en' && source === 'en') {
    return {
      translated_text: params.text,
      source_language: source === 'auto' ? 'en' : source,
      target_language: target,
      provider: 'amazon-translate',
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

    return {
      translated_text: out.TranslatedText,
      source_language: out.SourceLanguageCode ?? source,
      target_language: out.TargetLanguageCode ?? target,
      provider: 'amazon-translate',
    };
  } catch (err) {
    logger.warn({ err, target }, 'Amazon Translate request failed');
    throw new ServiceUnavailableError(
      'Translation service is temporarily unavailable. Check AWS Translate IAM permissions and region.',
      'TRANSLATE_UNAVAILABLE',
    );
  }
}

export async function synthesizeSpeech(params: {
  text: string;
  language: string;
}): Promise<{ audioBuffer: Buffer; contentType: string; voiceId: string }> {
  const lang = params.language.trim().toLowerCase();
  const voice = POLLY_VOICES[lang];
  if (!voice) {
    throw new UnprocessableEntityError(
      `Amazon Polly text-to-speech is not currently supported for language "${lang}". Supported voices: ${Object.keys(POLLY_VOICES).join(', ')}.`,
      'TTS_LANGUAGE_UNSUPPORTED',
    );
  }

  try {
    const out = await getPollyClient().send(
      new SynthesizeSpeechCommand({
        Text: params.text.slice(0, 2900),
        OutputFormat: 'mp3',
        VoiceId: voice.voiceId,
        Engine: voice.engine,
      }),
    );

    if (!out.AudioStream) {
      throw new Error('Empty audio stream from Amazon Polly');
    }

    const bytes = await out.AudioStream.transformToByteArray();
    return {
      audioBuffer: Buffer.from(bytes),
      contentType: out.ContentType ?? 'audio/mpeg',
      voiceId: voice.voiceId,
    };
  } catch (err) {
    if (err instanceof UnprocessableEntityError) throw err;
    logger.warn({ err, lang }, 'Amazon Polly request failed');
    throw new ServiceUnavailableError(
      'Speech synthesis service is temporarily unavailable. Check AWS Polly IAM permissions and region.',
      'POLLY_UNAVAILABLE',
    );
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
