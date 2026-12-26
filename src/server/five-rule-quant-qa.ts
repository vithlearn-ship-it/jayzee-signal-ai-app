import type { MarketSnapshotResponse, SymbolPair } from '../lib/types.ts';
import { buildChartEntrySignals } from '../lib/entry-signals.ts';
import { computeSignalToolTally } from '../lib/signal-counter.ts';

function fmt(val: number | undefined, symbol: SymbolPair): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function isKhmerText(text: string): boolean {
  return /[\u1780-\u17FF]/.test(text);
}

export function answerFiveRuleQuant(
  snapshot: MarketSnapshotResponse,
  question: string
): {
  answer: string;
  provider: 'quant_engine';
  model: string;
  symbol: string;
  timeframe: string;
  spotPrice: number;
  verdict: string;
  answeredAt: number;
} {
  const sym = snapshot.symbol;
  const tf = snapshot.timeframe;
  const spot = snapshot.ticker.price;
  const f = snapshot.fiveRuleSystem;
  const km = isKhmerText(question);
  const q = question.toLowerCase();

  if (!f) {
    return {
      answer: km
        ? `ទិន្នន័យ 5-Rule សម្រាប់ ${sym} ${tf} កំពុងផ្ទុក។ សូមរង់ចាំបន្តិចហើយសួរម្តងទៀត។`
        : `5-Rule data for ${sym} ${tf} is still warming up. Please try again shortly.`,
      provider: 'quant_engine',
      model: 'jayzee-quant-5rule-v1',
      symbol: sym,
      timeframe: tf,
      spotPrice: spot,
      verdict: 'WAIT',
      answeredAt: Date.now(),
    };
  }

  const kt = f.kTrend;
  const zl = f.zoneLock;
  const m5 = f.m5Guard;
  const tm = f.tradeMap;
  const dm = f.diamond;
  const aud = f.diamondAudit;

  const syn = f.synergy;
  const tally = computeSignalToolTally(f, spot);
  const entrySignals = buildChartEntrySignals(f, sym, tf, spot);

  const asksEntryPrep = /ready|prep|trigger|when.*entry|entry.*signal|ត្រៀម|ចូល.*ពេល|សញ្ញា.*ចូល/i.test(q);
  const asksCount = /count|tally|how many|signal.*tool|indicator.*count|រាប់|ប៉ុន្មាន|ឧបករណ៍|សញ្ញាសរុប/i.test(q);
  const asksSynergy = /synergy|playbook|archetype|backtest|risk\s*size|lot|size|ទំហំ|យុទ្ធសាស្ត្រ|សមត្ថភាព|ប្រវត្តិ/i.test(q);
  const asksKTrend = /k\s*trend|ktr|exhaust|respect|squeeze|slope|trend/i.test(q);
  const asksDiamond = /diamond|fake|trap|sweep|បន្លំ|ទុកចិត្ត/i.test(q);
  const asksM5 = /m5|shield|noise|lockout|whipsaw|spike/i.test(q);
  const asksZone = /zone|lock|break|rev|ចាក់សោ|តំបន់|បំបែក/i.test(q);
  const asksLevels = /op|mlp|kcb|pivot|ladder|កម្រិត/i.test(q);
  const asksPlan = /entry|sl|tp|buy|sell|plan|risk|rr|r:r|ចូល|កាត់ខាត|ទិញ|លក់/i.test(q);

  const sections: string[] = [];

  if (km) {
    if (asksEntryPrep) {
      const rd = entrySignals.readiness;
      const checks = rd.checklist
        .map((c) => `${c.status === 'PASS' ? '✅' : c.status === 'PREP' ? '🟡' : '⚪'} ${c.labelKm}: **${c.value}**`)
        .join('\n- ');
      const recentLine = entrySignals.recentEntries
        .slice(0, 3)
        .map((m) => `${m.labelKm} ${fmt(m.closePrice, sym)} (${m.barsAgo} ទៀនមុន)`)
        .join(' · ');
      sections.push(
        `**ប្រព័ន្ធត្រៀមចូល Entry (${sym} ${tf} · $${fmt(spot, sym)}) — ${rd.stageLabelKm} (${rd.scorePct}% · ${rd.passCount}/5)**`,
        `- លក្ខខណ្ឌបន្ទាប់: **${rd.nextTriggerKm}**`,
        `- ពិនិត្យ 5 ចំណុច:\n- ${checks}`,
        rd.entryLow !== null && rd.entryHigh !== null
          ? `- តំបន់ Entry: **${fmt(rd.entryLow, sym)}–${fmt(rd.entryHigh, sym)}** · SL: **${rd.stopLoss !== null ? fmt(rd.stopLoss, sym) : '—'}** · TP1/TP2: **${rd.tp1 !== null ? fmt(rd.tp1, sym) : '—'} / ${rd.tp2 !== null ? fmt(rd.tp2, sym) : '—'}**`
          : '',
        recentLine ? `- សញ្ញាថ្មីៗលើក្រាហ្វ: ${recentLine}` : ''
      );
    } else if (asksCount) {
      const voteList = (v: 'BUY' | 'SELL' | 'WAIT') =>
        tally.tools
          .filter((t) => t.vote === v)
          .map((t) => `${t.labelKm} (${t.value})`)
          .join(', ');
      sections.push(
        `**រាប់ឧបករណ៍ផ្ដល់សញ្ញា ${tally.total} ផ្ទាល់ (${sym} ${tf} · $${fmt(spot, sym)})**`,
        `- លទ្ធផលរួម: **${tally.strengthLabelKm}** — **${tally.buyCount} ទិញ · ${tally.sellCount} លក់ · ${tally.waitCount} រង់ចាំ** (${tally.agreementPct}% ស្របគ្នា)`,
        `- Core 5 Rules: **${tally.coreBuy} ទិញ · ${tally.coreSell} លក់ · ${tally.coreWait} រង់ចាំ** (ពី 5)`,
        tally.buyCount > 0 ? `- 🟢 ទិញ (${tally.buyCount}): ${voteList('BUY')}` : `- 🟢 ទិញ (0): គ្មាន`,
        tally.sellCount > 0 ? `- 🔴 លក់ (${tally.sellCount}): ${voteList('SELL')}` : `- 🔴 លក់ (0): គ្មាន`,
        tally.waitCount > 0 ? `- ⚪ រង់ចាំ (${tally.waitCount}): ${voteList('WAIT')}` : `- ⚪ រង់ចាំ (0): គ្មាន`,
        `- ចំណាំ: ឧបករណ៍ OP, MLP និង 30MA ធ្វើបច្ចុប្បន្នភាពរាប់សារថ្មីភ្លាមៗតាមតម្លៃផ្ទាល់។`
      );
    } else if (asksSynergy && syn) {
      const conflicts = syn.pairs.filter((p) => p.status === 'CONFLICT').map((p) => p.pair);
      const synergies = syn.pairs.filter((p) => p.status === 'SYNERGY').map((p) => p.pair);
      const btLines = syn.backtest.buckets
        .map((b) => `${b.label}: **${b.hitRatePct}%** (${b.wins}W/${b.losses}L, Avg ${b.avgR >= 0 ? '+' : ''}${b.avgR}R, PF ${b.profitFactor})`)
        .join(' · ');
      sections.push(
        `**Synergy & Playbook (${sym} ${tf}) — ${syn.archetypeLabel}**`,
        `- Weighted Score: **${syn.weightedBias} ${syn.weightedScore}/100** · Net Synergy: **${syn.synergyScore >= 0 ? '+' : ''}${syn.synergyScore}**`,
        `- Risk Size ណែនាំ: **${syn.riskLabel}** (${syn.riskReasons.join(', ')})`,
        `- គូ Rule ដែលត្រូវគ្នា: **${synergies.join(', ') || 'មិនទាន់មាន'}**`,
        conflicts.length > 0 ? `- ⚠️ គូ Rule ប៉ះទង្គិច: **${conflicts.join(', ')}**` : `- ✅ គ្មានគូ Rule ប៉ះទង្គិចធំឡើយ`,
        `- លក្ខខណ្ឌបន្ទាប់ (Next Trigger): **${syn.nextTrigger}**`,
        `- Backtest ពិត (${syn.backtest.totalSamples} ទិន្នន័យ, Zero-Lookahead): ${btLines}`
      );
    } else if (asksKTrend && kt) {
      const topLevels = kt.levelMatrix
        .filter((l) => l.touches > 0)
        .map((l) => `${l.id} (${fmt(l.price, sym)}: ${l.touches} ដង, Respect ${l.respectRatePct}%)`)
        .join(' · ');
      sections.push(
        `**K Trend (${sym} ${tf}) — ${kt.regime.replace('_', ' ')} (${kt.score >= 0 ? '+' : ''}${kt.score})**`,
        `- តំបន់បច្ចុប្បន្ន: **${kt.activeBandLabel}** · 30MA Slope: **${kt.ma30Slope} (${kt.ma30SlopePct}%)**`,
        `- ការប្រើប្រាស់ Range ប្រចាំថ្ងៃ: **${kt.dailyRangeUsedPct}% (${kt.exhaustionState})** · ATR: **${kt.atrRegime} (${kt.atrRatio}×)**`,
        `- គោលដៅបន្ទាប់: ↑ **${kt.nextUpLevel.id} (${fmt(kt.nextUpLevel.price, sym)})** / ↓ **${kt.nextDownLevel.id} (${fmt(kt.nextDownLevel.price, sym)})**`,
        topLevels ? `- ស្ថិតិ KTR 90 ទៀន: ${topLevels}` : `- មិនទាន់មានការប៉ះ KTR គ្រប់គ្រាន់ក្នុង 90 ទៀនចុងក្រោយទេ។`,
        `- អនុសាសន៍: ${kt.reactionBias === 'CONTINUATION' ? 'អាចតាមនិន្នាការពេល pullback ដោយដាក់ SL ច្បាស់។' : kt.reactionBias === 'MEAN_REVERSION' ? 'Range ហៀបអស់កម្លាំង — ប្រយ័ត្នការដេញតម្លៃនៅ KTR±2/±3។' : 'រង់ចាំការបិទទៀនច្បាស់ក្រៅ KTR+1 ឬ KTR-1។'}`
      );
      if (kt.warnings.length > 0) {
        sections.push(`- ការព្រមាន: ${kt.warnings[0]}`);
      }
    } else if (asksDiamond) {
      sections.push(
        `**ពិនិត្យ Diamond & Fakeout (${sym} ${tf}) — ${dm.qualityLabel ?? 'MODERATE'} (${dm.qualityScore ?? 0}%)**`,
        `- Diamond ឆ្លងកាត់ Filter: **${dm.confirmedCount ?? 0}✓** · ទប់ស្កាត់ Fakeout: **${dm.filteredFakeCount ?? 0}×**`,
        `- Pivot 01: **${fmt(dm.activeLine, sym)}** · Support/Resistance: **${fmt(dm.supportLine, sym)} / ${fmt(dm.resistanceLine, sym)}**`,
        aud
          ? `- Diamond Audit (${aud.lookbackBars} ទៀនពិត): Confirmed **${aud.confirmedFollowThroughPct}%** vs Blocked **${aud.blockedFollowThroughPct}%** (Edge ${aud.edgeDeltaPct >= 0 ? '+' : ''}${aud.edgeDeltaPct}%)`
          : '',
        dm.trapWarning
          ? `- ⚠️ ការព្រមាន Trap: ${dm.trapWarning}`
          : `- ✅ មិនមាន Bull/Bear Trap liquidity sweep ថ្មីៗឡើយ។`,
        `- ${(dm.qualityScore ?? 0) >= 67 && !dm.trapWarning ? 'គុណភាព Diamond ល្អ ប៉ុន្តែត្រូវប្រើរួមជាមួយ OP, M5 Shield និង Stop Loss ជានិច្ច។' : 'កុំទាន់ជឿជាក់ 100% — រង់ចាំការបញ្ជាក់បន្ថែមសិន។'}`
      );
    } else if (asksM5 && m5) {
      const fails = m5.checks.filter((c) => !c.passed).map((c) => c.label);
      sections.push(
        `**M5 Anti-Fakeout Shield (${sym} ${tf}) — ${m5.status.replace('_', ' ')} (${m5.passedCount}/${m5.totalChecks})**`,
        `- OP Crosses (20 ទៀន): **${m5.opCrossings20}** · Body Efficiency: **${m5.bodyEfficiencyPct}%**`,
        `- M15 Bias: **${m5.m15Bias}** · H1 Bias: **${m5.h1Bias}** · Spike: **${m5.spikeDetected ? 'YES' : 'NO'}**`,
        fails.length > 0
          ? `- ចំណុចមិនទាន់ជាប់: **${fails.join(', ')}**`
          : `- ✅ គ្រប់ 7 ចំណុចការពារ Noise សុទ្ធតែជាប់!`,
        `- ${m5.status === 'NOISE_LOCKOUT' ? 'សញ្ញាទិញ/លក់ត្រូវបានប្តូរទៅ WAIT ដើម្បីការពារ Fakeout។' : 'Diamond លើ M5 ប្រើ 7-bar closed fractal (មិន repaint លើ 3 ទៀនចុងក្រោយ)។'}`
      );
    } else if (asksZone && zl) {
      const failed = zl.checks.filter((c) => !c.passed).map((c) => c.label);
      sections.push(
        `**Confirmed Zone Lock (${sym} ${tf}) — ${zl.activeZone ? `LOCKED ${zl.activeZone.bias} Rev #${zl.activeZone.revision}` : zl.status}**`,
        zl.activeZone
          ? `- តំបន់ចាក់សោ: **${fmt(zl.activeZone.zoneLow, sym)} – ${fmt(zl.activeZone.zoneHigh, sym)}** (មិនកែប្រែឡើយ)`
          : `- ស្ថានភាពមុនចេញតំបន់: **${zl.preEmissionPassed}/${zl.preEmissionTotal}** លក្ខខណ្ឌបានជាប់`,
        zl.activeZone
          ? `- លក្ខខណ្ឌដោះសោ: ទៀនបិទលើស **${fmt(zl.activeZone.breakoutUp, sym)}** ឬក្រោម **${fmt(zl.activeZone.breakoutDown, sym)}**`
          : `- កំពុងរង់ចាំ: **${failed.join(', ') || 'Closed-bar confirmation'}**`,
        `- ប្រវត្តិ Breakout: **${zl.history.length}** លើក`
      );
    } else if (asksLevels) {
      sections.push(
        `**OP, MLP, Pivot & KTR Levels (${sym} ${tf} · $${fmt(spot, sym)})**`,
        `- Rule 01 (OP): **${fmt(f.op.price, sym)}** (${f.op.position}, ${f.op.distancePct >= 0 ? '+' : ''}${f.op.distancePct}%)`,
        `- Rule 03 (MLP): **${fmt(f.mlp.price, sym)}** (${f.mlp.position} · Confluence: **${f.mlp.dualConfluence}**)`,
        `- KTR Ladder: **KTR+2 ${fmt(f.op.ktrLevels.up2, sym)}** · **KTR+1 ${fmt(f.op.ktrLevels.up1, sym)}** · **KTR-1 ${fmt(f.op.ktrLevels.down1, sym)}** · **KTR-2 ${fmt(f.op.ktrLevels.down2, sym)}**`,
        `- Pivot 01: **${fmt(dm.activeLine, sym)}** · 30MA: **${fmt(f.ccry.ma30, sym)} (${f.ccry.ma30Bias})**`
      );
    } else if (asksPlan && tm) {
      sections.push(
        `**ផែនការ Execution (${sym} ${tf}) — ${tm.bias} (R:R 1:${tm.rrToTp2})**`,
        `- Entry Zone: **${fmt(tm.entryZoneLow, sym)} – ${fmt(tm.entryZoneHigh, sym)}**`,
        `- Stop Loss: **${fmt(tm.stopLoss, sym)}** (${tm.riskAtrMultiple}× ATR)`,
        `- TP1: **${fmt(tm.tp1, sym)}** · TP2: **${fmt(tm.tp2, sym)}** · TP3: **${fmt(tm.tp3, sym)}**`,
        zl?.activeZone
          ? `- 🔒 កម្រិតទាំងនេះត្រូវបានចាក់សោក្នុង **Rev #${zl.activeZone.revision}** រហូតទាល់តែទៀនបិទបំបែកតំបន់។`
          : `- ប្រយ័ត្ន: Zone មិនទាន់ LOCKED ទេ (${zl?.preEmissionPassed ?? 0}/${zl?.preEmissionTotal ?? 6}) — កាត់បន្ថយ Risk ឬរង់ចាំការបញ្ជាក់។`
      );
    } else {
      sections.push(
        `**សង្ខេប 5 Rules (${sym} ${tf} · $${fmt(spot, sym)}) — ${f.verdict.replace('_', ' ')} (${f.alignedCount}/5 · ${f.confidence}%)**`,
        `- ត្រៀម Entry: **${entrySignals.readiness.stageLabelKm} (${entrySignals.readiness.scorePct}% · ${entrySignals.readiness.passCount}/5)**`,
        `- រាប់ឧបករណ៍ (${tally.total}): **${tally.buyCount} ទិញ · ${tally.sellCount} លក់ · ${tally.waitCount} រង់ចាំ** (${tally.strengthLabelKm})`,
        `- 01 OP: **${fmt(f.op.price, sym)}** (${f.op.position}) · 02 CCRY: **${f.ccry.color}** (${f.ccry.bullMaCount}/10 MAs)`,
        `- 03 MLP: **${fmt(f.mlp.price, sym)}** (${f.mlp.position}) · 04 KSI: **${f.ksi.bias}** (${f.ksi.strengthLabel})`,
        `- 05 Diamond: **${dm.qualityLabel ?? 'MODERATE'} ${dm.qualityScore ?? 0}%** (${dm.confirmedCount ?? 0}✓ / ${dm.filteredFakeCount ?? 0}×)`,
        kt ? `- K Trend: **${kt.regime.replace('_', ' ')} (${kt.score >= 0 ? '+' : ''}${kt.score})** · Range Used **${kt.dailyRangeUsedPct}%**` : '',
        syn ? `- Playbook: **${syn.archetypeLabel}** · Risk Size **${syn.riskLabel}** (Net Synergy ${syn.synergyScore >= 0 ? '+' : ''}${syn.synergyScore})` : '',
        zl ? `- Zone Lock: **${zl.activeZone ? `LOCKED ${zl.activeZone.bias} R#${zl.activeZone.revision}` : `ANALYZING (${zl.preEmissionPassed}/${zl.preEmissionTotal})`}**` : '',
        m5 ? `- M5 Shield: **${m5.status.replace('_', ' ')} (${m5.passedCount}/${m5.totalChecks})**` : '',
        tm ? `- Plan: **${tm.bias}** · SL **${fmt(tm.stopLoss, sym)}** · TP1 **${fmt(tm.tp1, sym)}** · TP2 **${fmt(tm.tp2, sym)}**` : ''
      );
    }

    sections.push(
      `*(Live Quant Engine — ទិន្នន័យផ្សារផ្ទាល់។ ដាក់ **GEMINI_API_KEY** / **GROQ_API_KEY** ក្នុង Secrets ដើម្បីប្រើ AI LLM ពេញលេញ។)*`
    );
  } else {
    if (asksEntryPrep) {
      const rd = entrySignals.readiness;
      const checks = rd.checklist
        .map((c) => `${c.status === 'PASS' ? '✅' : c.status === 'PREP' ? '🟡' : '⚪'} ${c.label}: **${c.value}**`)
        .join('\n- ');
      sections.push(
        `**Entry Readiness Radar (${sym} ${tf} · $${fmt(spot, sym)}) — ${rd.stageLabel} (${rd.scorePct}% · ${rd.passCount}/5)**`,
        `- Next Trigger: **${rd.nextTrigger}**`,
        `- Checklist:\n- ${checks}`,
        rd.entryLow !== null && rd.entryHigh !== null
          ? `- Plan: Entry **${fmt(rd.entryLow, sym)}–${fmt(rd.entryHigh, sym)}** · SL **${rd.stopLoss !== null ? fmt(rd.stopLoss, sym) : '—'}** · TP2 **${rd.tp2 !== null ? fmt(rd.tp2, sym) : '—'}**`
          : ''
      );
    } else if (asksCount) {
      const voteList = (v: 'BUY' | 'SELL' | 'WAIT') =>
        tally.tools
          .filter((t) => t.vote === v)
          .map((t) => `${t.label} (${t.value})`)
          .join(', ');
      sections.push(
        `**Live ${tally.total}-Tool Signal Tally (${sym} ${tf} · $${fmt(spot, sym)})**`,
        `- Overall: **${tally.strengthLabel}** — **${tally.buyCount} BUY · ${tally.sellCount} SELL · ${tally.waitCount} WAIT** (${tally.agreementPct}% agreement)`,
        `- Core 5 Rules: **${tally.coreBuy} BUY · ${tally.coreSell} SELL · ${tally.coreWait} WAIT**`,
        tally.buyCount > 0 ? `- BUY (${tally.buyCount}): ${voteList('BUY')}` : `- BUY (0): None`,
        tally.sellCount > 0 ? `- SELL (${tally.sellCount}): ${voteList('SELL')}` : `- SELL (0): None`,
        tally.waitCount > 0 ? `- WAIT (${tally.waitCount}): ${voteList('WAIT')}` : `- WAIT (0): None`
      );
    } else if (asksSynergy && syn) {
      const btLines = syn.backtest.buckets
        .map((b) => `${b.label}: **${b.hitRatePct}%** (${b.avgR >= 0 ? '+' : ''}${b.avgR}R, PF ${b.profitFactor})`)
        .join(' · ');
      sections.push(
        `**Synergy & Playbook (${sym} ${tf}) — ${syn.archetypeLabel}**`,
        `- Weighted Score: **${syn.weightedBias} ${syn.weightedScore}/100** · Net Synergy: **${syn.synergyScore >= 0 ? '+' : ''}${syn.synergyScore}**`,
        `- Recommended Risk Size: **${syn.riskLabel}** (${syn.riskReasons.join(', ')})`,
        `- Next Trigger: **${syn.nextTrigger}**`,
        `- Zero-Lookahead Backtest: ${btLines}`
      );
    } else if (asksKTrend && kt) {
      sections.push(
        `**K Trend (${sym} ${tf}) — ${kt.regime.replace('_', ' ')} (${kt.score >= 0 ? '+' : ''}${kt.score})**`,
        `- Band: **${kt.activeBandLabel}** · 30MA Slope: **${kt.ma30Slope} (${kt.ma30SlopePct}%)**`,
        `- Daily Range Used: **${kt.dailyRangeUsedPct}% (${kt.exhaustionState})** · ATR: **${kt.atrRegime} (${kt.atrRatio}×)**`,
        `- Next Targets: ↑ **${kt.nextUpLevel.id} (${fmt(kt.nextUpLevel.price, sym)})** / ↓ **${kt.nextDownLevel.id} (${fmt(kt.nextDownLevel.price, sym)})**`,
        `- Summary: ${kt.actionSummary}`
      );
    } else if (asksZone && zl) {
      sections.push(
        `**Zone Lock (${sym} ${tf}) — ${zl.activeZone ? `LOCKED ${zl.activeZone.bias} R#${zl.activeZone.revision}` : zl.status}**`,
        `- ${zl.lastEventMessage}`,
        `- Pre-Emission Gate: **${zl.preEmissionPassed}/${zl.preEmissionTotal}**`
      );
    } else {
      sections.push(
        `**5-Rule Summary (${sym} ${tf} · $${fmt(spot, sym)}) — ${f.verdict.replace('_', ' ')} (${f.alignedCount}/5 · ${f.confidence}%)**`,
        `- Entry Readiness: **${entrySignals.readiness.stageLabel} (${entrySignals.readiness.scorePct}% · ${entrySignals.readiness.passCount}/5)**`,
        `- Signal Tally (${tally.total}): **${tally.buyCount} BUY · ${tally.sellCount} SELL · ${tally.waitCount} WAIT** (${tally.strengthLabel})`,
        `- 01 OP: **${fmt(f.op.price, sym)}** (${f.op.position}) · 02 CCRY: **${f.ccry.color}** (${f.ccry.bullMaCount}/10 MAs)`,
        `- 03 MLP: **${fmt(f.mlp.price, sym)}** (${f.mlp.position}) · 04 KSI: **${f.ksi.bias}** (${f.ksi.strengthLabel})`,
        `- 05 Diamond: **${dm.qualityLabel ?? 'MODERATE'} (${dm.qualityScore ?? 0}%)** · ${dm.confirmedCount ?? 0}✓ / ${dm.filteredFakeCount ?? 0}×`,
        kt ? `- K Trend: **${kt.regime.replace('_', ' ')} (${kt.score >= 0 ? '+' : ''}${kt.score})** · Range Used **${kt.dailyRangeUsedPct}%**` : '',
        zl ? `- Zone Lock: **${zl.activeZone ? `LOCKED R#${zl.activeZone.revision}` : `ANALYZING (${zl.preEmissionPassed}/${zl.preEmissionTotal})`}**` : '',
        tm ? `- Plan: **${tm.bias}** · Entry **${fmt(tm.entryZoneLow, sym)}–${fmt(tm.entryZoneHigh, sym)}** · SL **${fmt(tm.stopLoss, sym)}** · TP2 **${fmt(tm.tp2, sym)}** (1:${tm.rrToTp2})` : ''
      );
    }

    sections.push(
      `*(Built-in Live Quant Engine — add GEMINI_API_KEY or GROQ_API_KEY in Settings > Secrets for full LLM conversation.)*`
    );
  }

  return {
    answer: sections.filter(Boolean).join('\n'),
    provider: 'quant_engine',
    model: 'jayzee-quant-5rule-v1',
    symbol: sym,
    timeframe: tf,
    spotPrice: spot,
    verdict: f.verdict,
    answeredAt: Date.now(),
  };
}
