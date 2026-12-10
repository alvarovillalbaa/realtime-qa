import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { createPhoneQaServer } from '../src/app.mjs';
import { createTelephony } from '../src/telephony.mjs';
import { openingObservation } from '../src/trajectory.mjs';

const positivePath = '../lab/docs/results/2026/11-18/gen-3660-realtime-tool-discovery.json';
const failedPath = 'docs/results/2026/11-18/phone-job-verification.json';
const load = path => readFile(new URL('../' + path, import.meta.url));
const [positiveBytes, failedBytes] = await Promise.all([load(positivePath), load(failedPath)]);
const positive = JSON.parse(positiveBytes);
const failed = JSON.parse(failedBytes);
const archivedFailures = failed.originalLive.recorded.lanes;
const recordedChecks = positive.discovery.turns.map(({ sent, expected }) => ({ say: sent, expect: expected }));
const recordedFinish = positive.responses.map(response => response.finish);
assert.deepEqual(recordedFinish, [...recordedChecks.map(() => false), true]);
assert.equal(archivedFailures.length, 3);
const currentGoals = [
  'Learn which information the destination provides and verify one supported request.',
  'Identify an option the destination mentions and verify one detail about it.',
  'Discover a limitation the destination mentions and verify the available fallback.',
];
const phone = '+12025550123';
const account = 'AC' + '12'.repeat(16);
const from = '+12025550124';
const token = 'local-archive-lockstep';
const relayUrl = 'wss://fixture.invalid/relay';
const signature = createHmac('sha1', token).update(relayUrl).digest('base64');
const scratch = await mkdtemp(join(tmpdir(), 'phone-qa-recorded-discovery-'));
const nativeFetch = globalThis.fetch;
const originalKey = process.env.OPENAI_API_KEY;
const sockets = new Set();
const relays = [];
const providerContexts = [];
const failedRepliesUsed = new Set();
let phase = 'positive';
let projectedRepliesUsed = 0;
let providerSessions = 0;
let exhaustedArchives = 0;
let proof;
let server;

function connect(url, options) {
  assert.equal(url, 'wss://api.openai.com/v1/realtime?model=' + positive.model);
  assert.equal(options.headers.Authorization, 'Bearer recorded-fixture-key');
  const mode = phase;
  assert.ok(['positive', 'historicFailures'].includes(mode), 'Stored replay must skip Realtime');
  const socket = new EventEmitter();
  socket.readyState = WebSocket.OPEN;
  socket.close = socket.terminate = () => {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.readyState = WebSocket.CLOSED;
    sockets.delete(socket);
    socket.emit('close');
  };
  sockets.add(socket);
  const session = { id: 'recorded_fixture_' + ++providerSessions, type: 'realtime' };
  let sequence = 0;
  const emit = value => socket.emit('message', JSON.stringify(value));
  socket.send = raw => {
    const command = JSON.parse(raw);
    if (command.type === 'session.update') {
      assert.equal(command.session.max_output_tokens, 768);
      assert.deepEqual(command.session.output_modalities, ['text']);
      emit({ type: 'session.updated', session: { ...session, ...command.session } });
      return;
    }
    assert.equal(command.type, 'response.create');
    const { metadata, input, tool_choice, conversation } = command.response;
    assert.equal(conversation, 'none');
    assert.deepEqual(tool_choice, { type: 'function', name: 'phone_qa_decision' });
    assert.equal(metadata.qa_turn, input[0].id);
    const context = JSON.parse(input[0].content[0].text);
    const index = currentGoals.indexOf(context.goal);
    assert.ok(index >= 0);
    assert.equal(context.transcript[0]?.observe, true);
    providerContexts.push({ mode, goal: context.goal, turns: context.transcript.length, feedback: context.feedback?.reason });
    let output;
    if (mode === 'positive') {
      assert.ok(sequence < recordedFinish.length);
      const decision = { finish: recordedFinish[sequence], ...(recordedChecks[sequence] ?? {}) };
      output = [{ type: 'function_call', status: 'completed', name: tool_choice.name, arguments: JSON.stringify(decision) }];
      projectedRepliesUsed++;
    } else {
      const receipt = archivedFailures[index].replies[sequence];
      if (!receipt) {
        exhaustedArchives++;
        socket.close();
        return;
      }
      assert.equal(receipt.status, 'completed');
      output = receipt.tools.map(tool => ({ type: 'function_call', ...tool }));
      assert.equal(failedRepliesUsed.has(`${index}:${sequence}`), false);
      failedRepliesUsed.add(`${index}:${sequence}`);
    }
    emit({ type: 'response.done', response: { id: `${session.id}_${++sequence}`, status: 'completed', metadata, output } });
  };
  queueMicrotask(() => emit({ type: 'session.created', session }));
  return socket;
}

function attach(origin, mode, index, sid, nonce) {
  const client = new WebSocket(origin.replace('http:', 'ws:') + '/relay', { headers: { 'x-twilio-signature': signature } });
  sockets.add(client);
  client.once('close', () => sockets.delete(client));
  const done = once(client, 'close', { signal: AbortSignal.timeout(4500) });
  // Keep a fixture assertion attached even before the caller collects the result.
  void done.catch(() => {});
  const spoken = [];
  let ended = false;
  client.once('open', () => client.send(JSON.stringify({ type: 'setup', accountSid: account, callSid: sid,
    customParameters: { nonce } })));
  client.on('message', raw => {
    const event = JSON.parse(String(raw));
    if (event.type === 'end') {
      ended = true;
      client.close(1000);
      return;
    }
    assert.equal(event.type, 'text');
    assert.equal(event.last, true);
    spoken.push(event.token);
    const heard = event.token === openingObservation.say
      ? (mode === 'historicFailures' ? failed.fixture.replies[index] : positive.discovery.turns.map(turn => turn.received).join(' '))
      : mode === 'changedReply' && event.token === recordedChecks.at(-1).say
        ? 'The fictional pickup word is ash.'
        : positive.discovery.turns.find(turn => turn.sent === event.token)?.received;
    client.send(JSON.stringify({ type: 'prompt', last: true, voicePrompt: heard ?? failed.fixture.replies[index] }));
  });
  relays.push(done.then(([code]) => {
    assert.equal(code, 1000);
    assert.equal(ended, true);
    return spoken;
  }));
}

try {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const telephony = createTelephony({ account, token, from, relayUrl, realtimeConnect: connect });
  server = await createPhoneQaServer({ port, allowed: new Set([phone]), queueCall: telephony.queueCall,
    discoveryEnabled: true, data: pathToFileURL(scratch + '/') });
  server.on('upgrade', telephony.upgrade);
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  process.env.OPENAI_API_KEY = 'recorded-fixture-key';
  let calls = 0;
  let batchIndex = 0;
  const failureCalls = new Set();
  let failureTerminations = 0;
  const callResource = `https://api.twilio.com/2010-04-01/Accounts/${account}/Calls`;
  globalThis.fetch = async (url, request) => {
    if (url !== `${callResource}.json`) {
      const sid = url.match(/\/Calls\/(CA[a-f0-9]{32})\.json$/)?.[1];
      assert.ok(sid);
      assert.equal(url, `${callResource}/${sid}.json`);
      assert.ok(parseInt(sid.slice(2), 16) <= calls);
      if (request.method === 'GET' && !failureCalls.has(sid)) {
        return Response.json({ sid, account_sid: account, status: 'completed' });
      }
      assert.ok(failureCalls.has(sid));
      assert.equal(request.method, 'POST');
      assert.equal(request.body.get('Status'), 'completed');
      failureCalls.delete(sid);
      failureTerminations++;
      return Response.json({ sid, account_sid: account, status: 'completed' });
    }
    assert.equal(request.method, 'POST');
    assert.equal(request.body.get('To'), phone);
    const nonce = /name="nonce" value="([a-f0-9]{48})"/.exec(request.body.get('Twiml'))?.[1];
    assert.ok(nonce);
    const sid = 'CA' + (++calls).toString(16).padStart(32, '0');
    if (phase === 'historicFailures') failureCalls.add(sid);
    attach(origin, phase, batchIndex++, sid, nonce);
    return Response.json({ sid }, { status: 201 });
  };

  async function api(path, payload, status = 200) {
    const response = await nativeFetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(4500),
      ...(payload ? { method: 'POST', headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ phone, ...payload }) } : {}) });
    assert.equal(response.status, status);
    return response.json();
  }
  async function run(mode, scenario) {
    phase = mode;
    batchIndex = 0;
    const firstRelay = relays.length;
    const { id } = await api('/api/run', { consent: true, ...scenario }, 202);
    const signal = AbortSignal.timeout(4500);
    let job;
    do {
      await delay(15, undefined, { signal });
      job = await api('/api/run?id=' + encodeURIComponent(id));
    } while (job.state === 'running');
    assert.equal(job.state, 'completed');
    return { results: job.results, spoken: await Promise.all(relays.slice(firstRelay)) };
  }

  const prior = await run('historicFailures', { discover: 3 });
  assert.deepEqual(prior.spoken, currentGoals.map(() => [openingObservation.say]));
  assert.ok(prior.results.every(result => !result.draftId && result.status === 'relay_failed' &&
    result.cleanupConfirmed === true && result.providerStatus === 'completed'));
  assert.equal(failureTerminations, currentGoals.length);
  assert.equal(failureCalls.size, 0);
  assert.equal(failedRepliesUsed.size, archivedFailures.reduce((count, lane) => count + lane.replies.length, 0));
  assert.equal(exhaustedArchives, archivedFailures.length);
  const historicFeedback = providerContexts.filter(context => context.mode === 'historicFailures')
    .reduce((counts, { feedback }) => {
      if (feedback) counts[feedback] = (counts[feedback] ?? 0) + 1;
      return counts;
    }, {});
  assert.deepEqual(historicFeedback, { 'expected-phrase-in-question': 8, 'invalid-turn': 1, 'check-required': 1 });
  assert.deepEqual(await api('/api/suite?phone=' + encodeURIComponent(phone)), []);
  const found = await run('positive', { discover: 1 });
  const [draft] = found.results;
  assert.deepEqual(found.spoken, [[openingObservation.say, ...recordedChecks.map(check => check.say)]]);
  assert.equal(draft.result.passed, true);
  assert.deepEqual(draft.result.trajectory, [openingObservation, ...recordedChecks]);
  assert.equal(projectedRepliesUsed, recordedFinish.length);
  const observedSessions = providerSessions;
  const stored = await api('/api/trajectory', { id: draft.draftId, action: 'store' });
  assert.equal(stored.state, 'stored');
  const passed = await run('replay', { replayIds: [stored.id] });
  assert.deepEqual(passed.results[0].result, draft.result);
  const changed = await run('changedReply', { replayIds: [stored.id] });
  assert.equal(changed.results[0].result.failedTurn, 3);
  assert.deepEqual(changed.results[0].result.transcript.slice(1).map(turn => turn.passed), [true, false]);
  assert.equal(providerSessions, observedSessions);
  assert.equal(sockets.size, 0);
  const sha256 = value => createHash('sha256').update(value).digest('hex');
  proof = { archivedInputs: { [positivePath]: sha256(positiveBytes), [failedPath]: sha256(failedBytes) },
    originalFailedDecisionArgumentsUsed: failedRepliesUsed.size, projectedSuccessfulDecisionsUsed: projectedRepliesUsed,
    historicProposedQuestionsSpoken: 0, historicDraftsCreated: 0, historicArchivesExhausted: exhaustedArchives, historicFeedback,
    positiveContextLengths: providerContexts.filter(context => context.mode === 'positive').map(context => context.turns),
    archivedPositiveContextLengths: positive.requests.transcriptLengths,
    archivedScoredTurnsReproduced: recordedChecks.length, storedReplayPassed: true, mismatchFailedAtTurn: 3,
    replayProviderSessions: 0, simulatedCalls: calls, confirmedFailureTerminations: failureTerminations,
    providerNetworkRequests: 0, realCalls: 0 };
} finally {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  globalThis.fetch = nativeFetch;
  for (const socket of sockets) socket.terminate();
  try { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
  finally {
    await rm(scratch, { recursive: true, force: true });
    await assert.rejects(access(scratch), { code: 'ENOENT' });
  }
}
console.log(JSON.stringify({ ...proof, scratchRemoved: true }, null, 2));
