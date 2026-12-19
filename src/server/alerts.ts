import type { StoredSignal } from '../lib/types.ts';
import { log } from './logger.ts';

export async function sendAlert(title: string, message: string): Promise<void> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();

  if (tgToken && tgChatId) {
    try {
      await fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: tgChatId,
          text: `${title}\n\n${message}`,
          disable_web_page_preview: true,
        }),
      });
    } catch (err) {
      log('warn', 'telegram_alert_failed', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (webhookUrl) {
    try {
      const parsed = new URL(webhookUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await fetch(parsed.toString(), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title, message, timestamp: new Date().toISOString() }),
        });
      }
    } catch (err) {
      log('warn', 'webhook_alert_failed', { error: err instanceof Error ? err.message : String(err) });
    }
  }
}

export async function alertNewSignal(signal: StoredSignal): Promise<void> {
  if (signal.direction === 'NO_TRADE') return;
  const msg = [
    `${signal.symbol} ${signal.timeframe} — ${signal.direction} (${signal.confidence}%)`,
    `Score: ${signal.combinedScore > 0 ? '+' : ''}${signal.combinedScore}`,
    `Entry (${signal.tradePlan.entryType}): ${signal.tradePlan.entryPrice}`,
    `SL: ${signal.tradePlan.stopLoss} | TP1: ${signal.tradePlan.tp1} | TP2: ${signal.tradePlan.tp2}`,
    `Source: ${signal.dataSource}`,
  ].join('\n');
  await sendAlert('JayZee Signal AI Alert', msg);
}
