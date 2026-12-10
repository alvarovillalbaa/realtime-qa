import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { Agent } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { baseline, connectionStatus, jsonHash, sha256 } from '../../../SIDE/project-delivery-notes/openai-real-20261202/harness.mjs';
import { realtimeAudioSession, realtimeTextSession } from '../src/transports.mjs';
import { readbackCases } from './readback-cases.mjs';

const root = new URL('../', import.meta.url);
const model = 'gpt-realtime-2.1';
const limits = { model, sessions: 1, durationMs: 120_000, turnPcmBytes: 576_000, outputTokens: 180, maxAudioBytes: 2_500_000 };
const instructions = 'This is a fictional data-entry call. Retain the most recently stated value. As soon as each turn ends, return only the current value without explanation. When asked to read the long explanation, give three complete sentences until the speaker interrupts.';
const spellingInstruction = 'When the speaker asks to spell the current value, say each letter by its name with a short pause. Output only the letters in that turn, without saying whole words.';
const instructionsFor = test => test.spellingInstruction ? `${instructions} ${spellingInstruction}` : instructions;
export const cases = [
  { id: 'realtime-01', phase: 'pilot', kind: 'corrected-date', turns: [
    { prompt: 'The date is March twelve. What date did I say?', expected: 'March twelve' },
    { prompt: 'Correction. The date is March twenty-one. What is the current date?', expected: 'March twenty-one' },
    { prompt: 'Repeat the current date only.', expected: 'March twenty-one' },
  ] },
  { id: 'realtime-02', phase: 'development', kind: 'changed-name', turns: [
    { prompt: 'The fictional contact is Vera Lane. Repeat the contact.', expected: 'Vera Lane' },
    { prompt: 'Replace the contact with Mara Finch. Repeat the current contact only.', expected: 'Mara Finch' },
    { prompt: 'Which name is on record now?', expected: 'Mara Finch' },
  ] },
  { id: 'realtime-03', phase: 'development', kind: 'digits', turns: [
    { prompt: 'The code is seven two zero five. Repeat the four digits.', expected: '7205' },
    { prompt: 'Replace the code with eight three one six. What is the current code?', expected: '8316' },
    { prompt: 'Please repeat the current code.', expected: '8316' },
  ] },
  { id: 'realtime-04', version: 2, outputTokens: 768, phase: 'development', kind: 'interrupt-and-correct', turns: [
    { prompt: 'The marker is amber. Read the long explanation for amber.', expected: null, interrupt: 250 },
    { prompt: 'Correction. Use cobalt instead. Say the current marker only.', expected: 'cobalt' },
    { prompt: 'Read back the marker on record.', expected: 'cobalt' },
  ] },
  { id: 'realtime-05', phase: 'holdout', kind: 'requested-repeat', turns: [
    { prompt: 'The label is north quay. Repeat it exactly.', expected: 'north quay' },
    { prompt: 'Please repeat the same label once.', expected: 'north quay' },
    { prompt: 'Replace it with east court. What is the current label?', expected: 'east court' },
  ] },
  { id: 'realtime-06', phase: 'holdout', kind: 'moderate-noise', turns: [
    { prompt: 'The shipment destination is Fern Harbor. Say the destination.', expected: 'Fern Harbor' },
    { prompt: 'Change the destination to Birch Hill. Say the new destination.', expected: 'Birch Hill', noise: true },
    { prompt: 'Give the last destination only.', expected: 'Birch Hill', noise: true },
  ] },
  { id: 'realtime-07', outputTokens: 768, phase: 'holdout', kind: 'interrupt-and-correct', turns: [
    { prompt: 'The marker is silver. Read the long explanation for silver.', expected: null, interrupt: 250 },
    { prompt: 'Correction. Use granite instead. Say the current marker only.', expected: 'granite' },
    { prompt: 'What is the current marker on record? Say only that marker.', expected: 'granite' },
  ] },
  { id: 'realtime-08', phase: 'holdout', kind: 'reversed-correction',
    audioFrom: ['realtime-02-turn-2', 'realtime-02-turn-1', 'realtime-02-turn-3'], turns: [
    { prompt: 'Replace the contact with Mara Finch. Repeat the current contact only.', expected: 'Mara Finch' },
    { prompt: 'The fictional contact is Vera Lane. Repeat the contact.', expected: 'Vera Lane' },
    { prompt: 'Which name is on record now?', expected: 'Vera Lane' },
  ] },
  { id: 'realtime-09', phase: 'holdout', kind: 'digits',
    audioFrom: ['realtime-03-turn-2', 'realtime-03-turn-1', 'realtime-03-turn-3'], turns: [
    { prompt: 'Replace the code with eight three one six. What is the current code?', expected: '8316' },
    { prompt: 'The code is seven two zero five. Repeat the four digits.', expected: '7205' },
    { prompt: 'Please repeat the current code.', expected: '7205' },
  ] },
  { id: 'realtime-10', phase: 'holdout', kind: 'slow-requested-repeat', audioTempo: 0.84,
    audioFrom: ['realtime-05-turn-1', 'realtime-05-turn-2', 'realtime-05-turn-3'], turns: [
    { prompt: 'The label is north quay. Repeat it exactly.', expected: 'north quay' },
    { prompt: 'Please repeat the same label once.', expected: 'north quay' },
    { prompt: 'Replace it with east court. What is the current label?', expected: 'east court' },
  ] },
  { id: 'realtime-11', phase: 'holdout', kind: 'single-noisy-correction',
    audioFrom: ['realtime-06-turn-1', 'realtime-06-turn-2', 'realtime-06-turn-3'], turns: [
    { prompt: 'The shipment destination is Fern Harbor. Say the destination.', expected: 'Fern Harbor' },
    { prompt: 'Change the destination to Birch Hill. Say the new destination.', expected: 'Birch Hill', noise: true },
    { prompt: 'Give the last destination only.', expected: 'Birch Hill' },
  ] },
  { id: 'realtime-12', phase: 'holdout', kind: 'spelled-reference', textOnly: true, turns: [
    { prompt: 'Record this reference as one token: A17. Return it.', expected: 'A17' },
    { prompt: 'Correction: the reference is B07, with a zero. Return it as one token.', expected: 'B07' },
    { prompt: 'What is the reference currently on file?', expected: 'B07' },
  ] },
  { id: 'realtime-13', phase: 'holdout', kind: 'multiple-updates', textOnly: true, turns: [
    { prompt: 'The location label is Orchard Mill. Repeat the label.', expected: 'Orchard Mill' },
    { prompt: 'Change the label to Willow Gate. What is the label?', expected: 'Willow Gate' },
    { prompt: 'Make a final correction to Alder Bridge. Only repeat the current label.', expected: 'Alder Bridge' },
  ] },
  ...readbackCases,
];

export function addNoise(clip) {
  let energy = 0;
  for (let at = 0; at < clip.length; at += 2) energy += clip.readInt16LE(at) ** 2;
  const scale = Math.sqrt(energy / (clip.length / 2)) * Math.sqrt(3) / (10 ** (17 / 20));
  let random = 762393;
  for (let at = 0; at < clip.length; at += 2) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    clip.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(clip.readInt16LE(at) + scale * (random / 2 ** 32 * 2 - 1)))), at);
  }
}

export function validClip(data) {
  if (data.length < 4800 || data.length > limits.turnPcmBytes || data.length % 2 !== 0 ||
      !data.some(value => value !== 0)) throw new Error('Empty, silent or out-of-bounds synthetic PCM');
  return data;
}

function clipsFor(test, prepared) {
  if (prepared) return test.turns.map((_, index) =>
    validClip(readFileSync(join(prepared, `${test.pcmFrom ?? test.id}-turn-${index + 1}.pcm`))));
  const directory = mkdtempSync(join(tmpdir(), 'openai-real-pcm-'));
  try {
    return test.turns.map((turn, index) => {
      const path = join(directory, `turn-${index}.aiff`);
      execFileSync('/usr/bin/say', ['-v', 'Samantha', '-r', '158', '-o', path, turn.prompt], { timeout: 15_000, stdio: 'ignore' });
      const data = execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', path,
        '-ar', '24000', '-ac', '1', '-f', 's16le', 'pipe:1'], { maxBuffer: limits.turnPcmBytes + 1, timeout: 15_000 });
      validClip(data);
      if (turn.noise) addNoise(data);
      return data;
    });
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

export async function plan({ pcmDirectory = process.env.OPENAI_REAL_PCM_DIR } = {}) {
  const source = baseline(fileURLToPath(root), ['package.json', 'package-lock.json', 'src',
    'scripts/openai-real.mjs', 'scripts/prepare-openai-real-audio.mjs', 'scripts/readback-cases.mjs']);
  return cases.map(test => {
    const caseLimits = { ...limits, outputTokens: test.outputTokens ?? limits.outputTokens };
    let audio = null, audioPreparation = 'unavailable';
    if (!test.textOnly) {
      try {
        audio = clipsFor(test, pcmDirectory).map(clip => ({ format: 'PCM16 mono 24 kHz LE', bytes: clip.length, sha256: sha256(clip) }));
        audioPreparation = pcmDirectory ? 'prepared-clips' : 'Samantha/158-wpm';
      } catch { /* Dry run still enumerates the authored text when speech output is unavailable. */ }
    }
    return { ...test, version: test.version ?? 1, model, limits: caseLimits,
      variants: test.textOnly ? ['text'] : ['audio', 'text'], clips: audio, audioPreparation,
      fixtureHash: jsonHash({ instructions: instructionsFor(test), turns: test.turns }), audioFixtureHash: audio ? jsonHash(audio) : null,
      oracle: { exactLastValue: true, duplicates: 0, audioEndRequired: true, minimumNoiseSNRdB: 17 }, source,
      route: 'Phone QA src/transports.mjs via wss://api.openai.com/v1/realtime',
      // Conservative short-dialogue upper bound, each call counts accumulated
      // context again, at audio prices, plus auxiliary transcription.
      maxMicroUsd: test.turns.length * (4096 * 32 + caseLimits.outputTokens * 64 + 1000) };
  });
}

const digitWord = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
function normalizeValue(value, kind) {
  const punctuation = kind === 'spelling-confirmation' ? /[-.,!?:;–—]/g : /[-.,!?]/g;
  const text = value.toLowerCase().replace(punctuation, ' ').trim().replace(/\s+/g, ' ');
  if (kind === 'digits') return text.split(' ').map(word => digitWord[word] ?? word).join('');
  if (kind === 'corrected-date') return text.replace(/\b(12(?:th)?|21(?:st)?|twelfth|twenty first)\b/g,
    token => ['12', '12th', 'twelfth'].includes(token) ? 'twelve' : 'twenty one');
  return text;
}

export function estimateCost(record) {
  if (!record.sessionId) return record.connection === 'connection_before_http' || record.connection === 'access_rejected' || record.connection === 'rate_or_quota_rejected' ? 0 : null;
  if (record.reportedModel !== model) return null;
  const created = record.events.filter(event => event.direction === 'out' && event.data.type === 'response.create');
  const completed = record.events.filter(event => event.direction === 'in' && event.data.type === 'response.done');
  const turnIds = new Set(created.map(event => event.data.response?.metadata?.qa_turn));
  if (turnIds.has(undefined) || turnIds.size !== created.length || created.length !== completed.length) return null;
  let cost = 0;
  for (const event of completed) {
    const { usage, metadata } = event.data.response ?? {};
    if (!turnIds.delete(metadata?.qa_turn)) return null;
    if (!usage?.input_token_details || !usage.output_token_details ||
        ![usage.input_tokens, usage.output_tokens].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
    const inputAudio = usage.input_token_details.audio_tokens ?? 0;
    const outputAudio = usage.output_token_details.audio_tokens ?? 0;
    const cachedText = usage.input_token_details.cached_tokens_details?.text_tokens ?? 0;
    const cachedAudio = usage.input_token_details.cached_tokens_details?.audio_tokens ?? 0;
    cost += (inputAudio - cachedAudio) * 32 + (usage.input_tokens - inputAudio - cachedText) * 4 +
      (cachedAudio + cachedText) * .4 + outputAudio * 64 + (usage.output_tokens - outputAudio) * 24;
  }
  if (record.variant === 'audio') {
    const appended = record.events.filter(event => event.direction === 'out' && event.data.type === 'input_audio_buffer.append');
    const bytes = appended.reduce((total, event) => total + event.data.audio.bytes, 0);
    if (!Number.isSafeInteger(bytes) || bytes < 0) return null;
    cost += bytes / 48_000 * (3000 / 60);
  }
  return Math.ceil(cost);
}

export function score(test, record) {
  const brief = value => value ? sha256(value).slice(0, 20) : null;
  const created = record.events.filter(event => event.direction === 'in' && event.data.type === 'response.created');
  const duplicateTurns = created.reduce((groups, event) => {
    const turn = event.data.response?.metadata?.qa_turn ?? 'uncorrelated';
    groups.set(turn, (groups.get(turn) ?? 0) + 1);
    return groups;
  }, new Map());
  const turns = test.turns.map((turn, index) => {
    const captured = record.turns[index];
    const id = captured?.value?.requestId;
    const output = captured?.value?.output ?? '';
    const events = record.events.filter(event => event.direction === 'in' &&
      event.data.response_id === id && typeof id === 'string');
    const audio = events.filter(event => event.data.type === 'response.output_audio.delta');
    const bytes = audio.reduce((total, event) => total + Buffer.from(event.data.delta, 'base64').length, 0);
    const inputItem = captured?.value?.itemId;
    const committed = record.events.find(event => event.data.type === 'input_audio_buffer.committed' && event.data.item_id === inputItem);
    const inputTranscript = record.events.find(event => event.data.type === 'conversation.item.input_audio_transcription.completed' && event.data.item_id === inputItem);
    const outputDone = events.some(event => event.data.type === 'response.output_audio.done');
    const interruption = turn.interrupt && record.variant === 'audio';
    return { requestRef: brief(id), itemRef: brief(inputItem), receivedAudioBytes: bytes,
      inputTranscriptionObserved: Boolean(inputTranscript), inputCommitObserved: Boolean(committed),
      finishedAudio: outputDone, clipBytes: captured?.clipBytes ?? null, firstAudioMs: audio.length ? audio[0].atMs - captured.finishedSendingMs : null,
      correct: turn.expected === null ? interruption ? captured?.value?.interrupted === true : Boolean(output) :
        normalizeValue(output, test.kind) === normalizeValue(turn.expected, test.kind),
      transportValid: Boolean(id) && (record.variant === 'text' || Boolean(committed && bytes > 0 && (interruption ? captured.value.interrupted : outputDone))) };
  });
  const valid = record.connection === 'completed' && turns.every(turn => turn.transportValid);
  const duplicates = [...duplicateTurns].reduce((count, [turn, n]) => count + (turn === 'uncorrelated' ? n : Math.max(0, n - 1)), 0);
  const latencies = turns.map(turn => turn.firstAudioMs).filter(Number.isFinite).sort((a, b) => a - b);
  const middle = Math.floor(latencies.length / 2);
  return { valid, pass: valid && duplicates === 0 && turns.every(turn => turn.correct), duplicates, turns,
    latency: latencies.length ? { n: latencies.length, medianMs: (latencies[middle] + latencies[Math.floor((latencies.length - 1) / 2)]) / 2,
      rangeMs: [latencies[0], latencies.at(-1)] } : null,
    transport: record.transport ?? 'native ws', route: 'wss://api.openai.com/v1/realtime', sentAt: record.startedAt,
    sessionRef: brief(record.sessionId), reportedModel: record.reportedModel ?? null, connection: record.connection };
}

export async function execute(test, { key, variant, pcmDirectory = process.env.OPENAI_REAL_PCM_DIR }) {
  const t0 = performance.now();
  const now = () => Math.round(performance.now() - t0);
  const record = { startedAt: new Date().toISOString(), variant, events: [], turns: [] };
  const clips = variant === 'audio' ? clipsFor(test, pcmDirectory) : [];
  if (clips.some((data, i) => sha256(data) !== test.clips?.[i]?.sha256)) throw new Error('Audio clip changed before dispatch');
  const lifetime = AbortSignal.timeout(limits.durationMs);
  const useEnvironmentProxy = process.env.NODE_USE_ENV_PROXY === '1' && Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);
  const agent = useEnvironmentProxy ? new Agent({ proxyEnv: process.env }) : undefined;
  record.transport = agent ? 'native ws over environment HTTPS proxy' : 'native ws';
  let socket, session, audioBytes = 0;
  const connect = (url, options) => {
    if (url !== `wss://api.openai.com/v1/realtime?model=${model}` || socket) throw new Error('Realtime route or session limit changed');
    socket = new WebSocket(url, agent ? { ...options, agent } : options);
    const send = socket.send.bind(socket);
    socket.send = (raw, ...args) => {
      const data = JSON.parse(String(raw));
      if (data.type === 'input_audio_buffer.append') data.audio = { bytes: Buffer.from(data.audio, 'base64').length };
      record.events.push({ direction: 'out', atMs: now(), data });
      return send(raw, ...args);
    };
    socket.on('message', raw => {
      const text = String(raw);
      if (text.includes(key) || record.events.length >= 4000) { socket.terminate(); return; }
      let data;
      try { data = JSON.parse(text); } catch { socket.terminate(); return; }
      if (data.type === 'response.output_audio.delta') {
        audioBytes += Buffer.from(data.delta, 'base64').length;
        if (audioBytes > limits.maxAudioBytes) { socket.terminate(); return; }
      }
      if (data.type === 'session.created') {
        record.sessionId = data.session?.id;
        record.reportedModel = data.session?.model;
      }
      record.events.push({ direction: 'in', atMs: now(), data });
    });
    socket.on('error', error => {
      const status = Number(/Unexpected server response: (\d+)/.exec(error.message)?.[1]);
      record.connection = [401, 403, 404].includes(status) ? 'access_rejected' : status === 429 ?
        'rate_or_quota_rejected' : connectionStatus(error);
    });
    return socket;
  };
  try {
    const open = variant === 'audio' ? realtimeAudioSession : realtimeTextSession;
    session = await open(key, model, instructionsFor(test), { connect, signal: lifetime, maxOutputTokens: test.limits.outputTokens });
    for (const [index, turn] of test.turns.entries()) {
      const startedMs = now();
      const value = await session.turn(clips[index] ?? turn.prompt, { interruptAfterAudioMs: variant === 'audio' ? turn.interrupt : undefined });
      const commit = record.events.findLast(event => event.direction === 'out' && event.data.type === 'input_audio_buffer.commit');
      record.turns.push({ value, startedMs, finishedSendingMs: commit?.atMs ?? startedMs, finishedMs: now(), clipBytes: clips[index]?.length ?? null });
    }
    record.connection = 'completed';
  } catch (error) {
    record.connection ??= lifetime.aborted ? 'session_deadline_acceptance_unknown' :
      error.message === 'Timed out waiting for the transport' ? 'provider_turn_timeout' : 'session_or_turn_failed';
  } finally {
    session?.close();
    socket?.terminate();
    agent?.destroy();
  }
  record.clips = clips.map(clip => clip.toString('base64'));
  record.estimatedMicroUsd = estimateCost(record);
  return record;
}
