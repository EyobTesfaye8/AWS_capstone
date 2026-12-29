import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockTranslateSend } = vi.hoisted(() => ({
  mockTranslateSend: vi.fn(),
}));

vi.mock('@aws-sdk/client-translate', () => ({
  TranslateClient: vi.fn().mockImplementation(() => ({
    send: mockTranslateSend,
  })),
  TranslateTextCommand: vi.fn().mockImplementation((input: unknown) => ({ input })),
}));

import {
  clearTranslationCache,
  splitTextForMyMemory,
  translateText,
} from '../../src/services/aws-ai.service';

beforeEach(() => {
  mockTranslateSend.mockReset();
  clearTranslationCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('aws-ai.service translateText', () => {
  it('uses Amazon Translate as primary and caches results', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    mockTranslateSend.mockResolvedValueOnce({
      TranslatedText: 'የፖም ሻካራነት',
      SourceLanguageCode: 'en',
      TargetLanguageCode: 'am',
    });

    const first = await translateText({
      text: 'Apple Scab',
      targetLanguage: 'am',
    });
    const second = await translateText({
      text: 'Apple Scab',
      targetLanguage: 'am',
    });

    expect(first).toEqual({
      translated_text: 'የፖም ሻካራነት',
      source_language: 'en',
      target_language: 'am',
      provider: 'amazon-translate',
    });
    expect(second).toEqual(first);
    expect(mockTranslateSend).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to MyMemory when Amazon Translate is blocked by SCP', async () => {
    mockTranslateSend.mockRejectedValueOnce(new Error('AccessDeniedException: explicit deny in SCP'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          responseStatus: 200,
          quotaFinished: false,
          responseData: { translatedText: 'የወደቁ ቅጠሎችን ያስወግዱ።' },
        }),
        { status: 200 },
      ),
    );

    const res = await translateText({
      text: '- Remove fallen leaves.',
      targetLanguage: 'am',
    });

    expect(res.provider).toBe('mymemory-fallback');
    expect(res.target_language).toBe('am');
    expect(res.source_language).toBe('en');
    expect(res.translated_text).toBe('- የወደቁ ቅጠሎችን ያስወግዱ።');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(calledUrl.origin).toBe('https://api.mymemory.translated.net');
    expect(calledUrl.searchParams.get('langpair')).toBe('en|am');
  });

  it('throws 503 TRANSLATE_UNAVAILABLE when both primary and fallback fail', async () => {
    mockTranslateSend.mockRejectedValueOnce(new Error('SCP deny'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          responseStatus: 429,
          quotaFinished: true,
          responseDetails: 'quota exceeded',
        }),
        { status: 200 },
      ),
    );

    await expect(
      translateText({
        text: 'Apply fungicide.',
        targetLanguage: 'am',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'TRANSLATE_UNAVAILABLE',
    });
  });

  it('chunks long paragraphs cleanly under 400 chars', () => {
    const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} describes apple scab prevention.`).join(' ');
    const chunks = splitTextForMyMemory(long, 150);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(150);
    }
  });
});
