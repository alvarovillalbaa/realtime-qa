import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { addNoise, cases, validClip } from './openai-real.mjs';
import { sha256 } from '../../../SIDE/project-delivery-notes/openai-real-20261202/harness.mjs';

const [rootArg, outputName = 'realtime-pcm-v3', ...extra] = process.argv.slice(2);
if (!rootArg || !/^realtime-pcm-v[0-9]+$/.test(outputName) || extra.length) {
  throw new Error('Supply the private directory containing the authored AIFF files and an optional versioned PCM directory name');
}
const root = resolve(rootArg);
const ownerOnly = path => {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 || realpathSync(path) !== path) {
    throw new Error('Use an owner-only source and output directory');
  }
};
ownerOnly(root);
const output = join(root, outputName);
if (!existsSync(output)) mkdirSync(output, { mode: 0o700 });
ownerOnly(output);

function saveOnce(path, bytes) {
  if (existsSync(path)) {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 || !readFileSync(path).equals(bytes)) {
      throw new Error('A different or non-private audio artifact already exists');
    }
    return;
  }
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' });
}

const originalHashes = new Set();
const matrixVersion = Number(outputName.split('v').at(-1));
const items = cases.filter(test => !test.textOnly && !test.pcmFrom &&
    (test.audioMatrixVersion ?? (test.audioFrom ? 4 : 3)) <= matrixVersion)
  .flatMap(test => test.turns.map((turn, index) => {
  const name = `${test.id}-turn-${index + 1}`;
  const sourceName = test.audioFrom?.[index] ?? name;
  const source = join(root, sourceName + '.aiff');
  const stat = lstatSync(source);
  if (!stat.isFile() || stat.size > 2_000_000) throw new Error(`Invalid authored audio input ${name}`);
  const original = readFileSync(source);
  const originalHash = sha256(original);
  if (!test.audioFrom && originalHashes.has(originalHash)) throw new Error(`Repeated original audio at ${name}`);
  originalHashes.add(originalHash);
  const bytes = validClip(execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'aiff', '-i', 'pipe:0',
    ...test.audioTempo ? ['-af', `atempo=${test.audioTempo}`] : [],
    '-ar', '24000', '-ac', '1', '-f', 's16le', 'pipe:1'], { input: original, maxBuffer: 580_000, timeout: 15_000 }));
  const cleanHash = sha256(bytes);
  let noiseSNRdB = null;
  if (turn.noise) {
    const clean = Buffer.from(bytes);
    addNoise(bytes);
    let signal = 0, noise = 0;
    for (let at = 0; at < bytes.length; at += 2) {
      const sample = clean.readInt16LE(at);
      signal += sample ** 2;
      noise += (bytes.readInt16LE(at) - sample) ** 2;
    }
    noiseSNRdB = Math.round(100 * Math.log10(signal / noise)) / 10;
    if (noiseSNRdB < 16 || noiseSNRdB > 18) throw new Error(`Noise level outside the fixture range for ${name}`);
  }
  return { name, bytes, metadata: { name, prompt: turn.prompt, expected: turn.expected, originalHash, cleanHash,
    ...(test.audioFrom ? { sourceName, tempo: test.audioTempo ?? 1 } : {}),
    pcmHash: sha256(bytes), byteLength: bytes.length, durationMs: Math.round(bytes.length / 48), noiseSNRdB } };
}));

for (const item of items) saveOnce(join(output, item.name + '.pcm'), item.bytes);
const receipt = { schema: 1, source: 'macOS Automator Text to Audio File / Samantha', format: 'PCM16 mono 24 kHz LE',
  clips: items.map(item => item.metadata) };
saveOnce(join(output, 'receipt.json'), Buffer.from(JSON.stringify(receipt, null, 2) + '\n'));
console.log(JSON.stringify({ clips: items.length, format: receipt.format,
  durationMs: items.reduce((total, item) => total + item.metadata.durationMs, 0),
  noiseSNRdB: receipt.clips.flatMap(item => item.noiseSNRdB === null ? [] : [item.noiseSNRdB]) }));
