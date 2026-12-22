import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

const SYSTEM = readFileSync(new URL('./system-prompt.md', import.meta.url), 'utf8');
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-6';

export const aiConfigured = () => Boolean(
  process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE
  || existsSync(join(homedir(), '.config', 'anthropic')),
);

export async function streamProposal(userMessage, { onText, signal }) {
  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium' },
    // 安全判定で断られたとき、API側で別モデルに切り替える
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: userMessage }],
  }, { signal });
  stream.on('text', onText);
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') throw new Error('AIが回答を控えました。');
  if (message.stop_reason === 'max_tokens') throw new Error('AIの回答が長すぎて途中で切れました。');
  const markdown = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!markdown.trim()) throw new Error('AIの回答が空でした。');
  return markdown;
}

export function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return 'Claude APIの認証に失敗しました。APIキーの設定を確認してください。';
  if (err instanceof Anthropic.RateLimitError) return 'Claude APIの利用上限に達しました。時間をおいて試してください。';
  if (err instanceof Anthropic.APIConnectionError) return 'Claude APIに接続できませんでした。';
  if (err instanceof Anthropic.APIError) return `Claude APIがエラーを返しました（${err.status ?? '不明'}）。`;
  return err.message;
}
