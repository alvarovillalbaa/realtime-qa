# Phone QA

Phone QA explores response paths on a consenting test destination. Twilio Conversation Relay transcribes the respondent and speaks each tester turn. OpenAI Realtime proposes discovery turns and observable response phrases. Review and refine a successful draft before storing it. Replay reads the stored turns and checks the transcript without an OpenAI Realtime connection.

## Start locally

```sh
npm ci
node --env-file="$HOME/.config/gen-3660/provider.env" --env-file="$HOME/.config/gen-3660/phone.env" server.mjs
```

Open `http://127.0.0.1:4174`. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_RELAY_URL`, and `QA_ALLOWED_NUMBERS` in the private phone env file. The relay must be a Twilio-accessible TLS WebSocket at `/relay` and forward only that route to the app. `QA_ALLOWED_NUMBERS` is a comma-separated list of approved E.164 numbers. Enable Conversation Relay for the account. Use an owned test destination, obtain participant consent, then confirm it from the app before starting.

Open the suite for the entered number. Select stored trajectories to replay and choose 0–3 discoveries. Calls run in batches of up to three. The destination stays fixed while the run is active. Changing the number clears the prior selection, results, and consent. A successful exploration creates a draft when its utterances and expected phrases are new to the active suite. Duplicate results remain visible in the run. The **Refine**, **Store**, and **Discard** controls manage the suite. Active run results include the heard text, the expected phrases, and the first failed turn. The ignored `data/` directory stores trajectory definitions and the current call hold.

Exploration receives up to eight distinct scoring checks from the destination’s active suite in at most 6,000 bytes of JSON. Each entry includes the question, its scoring phrases, and whether it is stored or a draft. Calls in the same batch share a snapshot. When earlier calls save drafts, the next batch sees those checks first. Replays continue to use their own stored steps. [Coverage verification](docs/results/2026/11-18/discovery-coverage-verification.json)

When a run includes both kinds of calls, discovery starts in the first batch alongside stored replays. Results list the selected replays in order, followed by discoveries. [Mixed call verification](docs/results/2026/11-18/mixed-call-verification.json)

**Store** validates and saves the steps currently in the editor. A test call starts when you run the stored trajectory. Unsaved text in other cards survives a suite refresh while the same number is open.

Phone QA validates every selected replay before reserving the batch or
starting a call. If a saved trajectory has missing or invalid steps, use
**Refine** to replace them and then **Store**. Each replay needs one to five
turns and at least one scored check.
[Worked replay admission example](docs/references/transcript-phrase-matching.md#validate-a-replay-before-admitting-calls)

If a call ends early or times out, its result keeps completed turns and their check outcomes. The other calls in the batch can finish independently. [Interrupted call verification](docs/results/2026/11-18/interrupted-relay-verification.json)

After the relay fails, Phone QA asks Twilio to end the known call. A terminal receipt for the same account and call releases the next batch. If the status remains unresolved, Phone QA skips later calls, keeps the workspace hold, and displays the missing confirmation alongside any completed checks. [Twilio Call resource](https://www.twilio.com/docs/voice/api/call-resource#update-a-call) · [Relay cleanup verification](docs/results/2026/11-19/interrupted-relay-cleanup-verification.json)

After scoring the final reply, Phone QA ends the relay session and uses the Call resource to confirm termination. If the status is still active, it requests completion. The termination check has a six-second limit. The result keeps its verdict and transcript even when termination remains unresolved. In that case the workspace hold stops later calls. [Twilio end session message](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages#end-session-message) · [Scored call verification](docs/results/2026/11-19/scored-call-terminal-verification.json)

While waiting for the relay, Phone QA checks the call status in Twilio. A busy, unanswered, cancelled, failed, or completed call can settle the attempt before the deadline. Once the signed relay connects, the conversation determines the outcome. Unresolved calls keep the two-minute deadline. [Twilio Call resource](https://www.twilio.com/docs/voice/api/call-resource) · [Local call-status verification](docs/results/2026/11-18/early-call-status-verification.json)

At the deadline, Phone QA closes any open relay and gives Twilio up to six seconds to confirm the known call has ended. If the confirmation is missing, the run marks later trajectories as skipped and shows the unresolved timeout. The Twilio call itself also has a provider-side ring timeout and duration limit. [Call update contract](https://www.twilio.com/docs/voice/api/call-resource#update-a-call) · [Deadline verification](docs/results/2026/11-18/call-deadline-cleanup-verification.json)

If a call creation response is lost, returns a server error, or lacks a valid call ID, Phone QA treats the call as unresolved. If an early signed relay already supplied the ID for the same account and nonce, Phone QA can request termination without speaking. When termination remains unconfirmed, the rest of the current batch settles and later calls are skipped. An explicit rejection, including HTTP 429, leaves later batches available. [Twilio call creation errors](https://www.twilio.com/docs/api/errors/20500) · [Twilio HTTP 429](https://www.twilio.com/docs/api/errors/20429)

Before dispatch, Phone QA writes a private hold with the local run ID and start time. An unresolved call or process exit can leave the hold in place across restarts. If Twilio and the signed relay report different call IDs, the relay closes before speaking and the hold stays in place. New runs are blocked for that workspace and suite editing stays available. To clear a leftover hold, stop all Phone QA instances sharing the data directory and verify in Twilio that no call from the held run is still active. Remove `data/call-hold.json` and start Phone QA again. Preserve the trajectory files. [Call hold verification](docs/results/2026/11-19/durable-call-hold-verification.json)

Choose **Add a custom check** when you know what the destination should say. Enter what to verify, one to five expected phrases, and up to five optional disallowed phrases, one per line. This replaces the first new scenario with a single scored exchange. Realtime plans the question, and the app asks for a revision if the question includes a scoring phrase. A reply passes when it contains every expected phrase and none of the disallowed phrases. Matching uses complete words and ignores case and punctuation. The result shows any disallowed phrases it matched. A passing check can become a draft and be replayed after storage.

Ordinary discovery starts with an unscored QA greeting and question. Realtime can ask one unscored clarification before the first check. Every required phrase and at least one phrase in an alternative group for that first check must appear in the respondent’s finalized replies. If the first proposal uses unheard wording, Realtime receives feedback before the caller speaks. The trajectory editor accepts up to two observations at the start with `"observe": true` and spoken text. [Grounded discovery verification](docs/results/2026/11-18/grounded-first-check-verification.json)

Scored turns can use `expect` for phrases that must all appear, `expectAny` for equivalent wordings of one fact, and `reject` for phrases that must be absent. A turn with both positive checks must satisfy both. The result names the alternative it matched. Replay repeats the stored turns and checks the scored replies deterministically.
[Phrase matching, Unicode marks, and worked examples](docs/references/transcript-phrase-matching.md)

Automatic discovery can propose a `reject` phrase for a concrete contradiction to the expected result. A match fails the check even when the response also contains an accepted wording. The signed-relay fixture stored a passing check, reproduced a contradiction in replay with zero Realtime sessions, and stopped an otherwise matching interim transcript from passing. [Final-transcript verification](docs/results/2026/11-18/final-transcript-verification.json)

The call requests finalized prompts and disables unfinished prompts at hangup and input events during agent playback. Scoring uses the final prompt for each turn. [Twilio ConversationRelay settings](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay) · [Twilio prompt messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)

For a long reply, Phone QA checks the full final transcript received from the relay. The results and discovery context keep a preview of up to 2,000 characters. The result labels the preview and shows matched scoring phrases, including phrases that occur after the preview. [Full transcript verification](docs/results/2026/11-19/full-final-transcript-verification.json)

Ordinary discovery can make up to seven proposals and speak up to five turns, including its observations. It can ask a follow-up when an expected phrase is missing. Invalid proposals receive feedback before speech, including questions that contain an expected scoring phrase. Draft creation requires at least one scored reply and every spoken check to pass. Stored replays stop at the first failed check. The results mark observations as unscored and show matches for the scored turns.

The signed-relay fixture stored a morning-pass check and replayed it successfully when the respondent used a second allowed wording. A reply about the wrong pass and a reply with an unlisted time both failed. All 20 local tests passed, and seven retained turn verdicts from the earlier live discovery archive reproduced. [Phrase alternatives verification](docs/results/2026/11-18/phrase-alternatives-verification.json)

### Ground the first check in complete replies

Phone QA checks phrases against up to two complete finalized observations
held in memory. The planner and result receive previews of at most 2,000
characters. Truncation can hide a phrase or split a word. For example, a preview
ending in `nine` may have come from a reply that says `ninety`. The same
whole-word rule used for scoring checks the complete observation and rejects a
proposal that expects `nine` in that case. A phrase must occur within one
reply. Different checks can use different replies, such as `morning pass` in
the greeting and `nine` in the clarification.
[Boundary and replay tests](test/transports.test.mjs) · [Verification](../lab/docs/results/2026/11-20/phone-qa-observation-grounding.md)

## Verification

The native check opens the actual app in sandboxed Chrome. It uses a temporary suite, loopback WebSockets for both scripted peers, and an intercepted Twilio REST endpoint. It verifies consent and destination checks, three concurrent discoveries, draft editing, passing and failing replay, and the busy result. Set `QA_PLAYWRIGHT_MODULE` to an installed Playwright `index.mjs`. Set `QA_CHROME_PATH` when using system Chrome. [Native loopback verification](docs/results/2026/11-19/native-loopback-verification.json)

```sh
env -i PATH="$PATH" \
  QA_PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs \
  QA_CHROME_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  node scripts/verify-native.mjs
```

`node --test` covers relay signature checking, phrase matching, and deterministic replay without the discovery model. The request-handler test uses instrumented transports to check approved-number and consent enforcement, three concurrent discoveries, duplicate run rejection, transcript replay, and draft edits. Socket fixtures exercise the event adapter from session setup through discovery and replay. The adapter verifies the session ID, text-only mode, and the configured output cap in the provider's acknowledgement. Plain text sessions use 350 tokens and wait for the current user item before requesting a response. Discovery uses 768 tokens, supplies the transcript with each request, and requires one completed `phone_qa_decision` function call before processing the decision. The adapter closes on cancellation or a relay disconnect. [Session acknowledgement](https://developers.openai.com/api/reference/resources/realtime/server-events#session.updated) · [OpenAI client events](https://developers.openai.com/api/reference/resources/realtime/client-events#response.create) · [Current offline suite](../lab/docs/results/2026/11-21/standalone-node-source-suites.md)

The configured model returned HTTP 200 on metadata lookup. Homebrew curl completed an authenticated WebSocket upgrade and received `session.created` for `gpt-realtime-2.1-mini`. OpenAI rejected curl's binary configuration frame. The standalone text-frame client hit a DNS error in the managed shell. [Live handshake record](../lab/docs/results/2026/11-18/gen-3660-realtime-live-handshake.json)

A Safari WebRTC data-channel test confirmed text-only mode with the 350-token cap and completed two replies in the same live session. The initial turn with a 37-character item ID returned a string-length error. The corrected run used 29-character IDs, and the shared WebSocket adapter now uses the same format. [WebRTC verification](../lab/docs/results/2026/11-18/gen-3660-realtime-webrtc.json)

Three discovery trials using free-form model messages produced no usable decision. One was incomplete, one failed JSON parsing, and one contained no text action. [WebSocket discovery trials](../lab/docs/results/2026/11-18/gen-3660-realtime-websocket-discovery.json)

A local Safari fixture connected to OpenAI Realtime and received three structured decisions. The fictional Conversation Relay completed and scored the two resulting turns. Replaying that trajectory opened zero additional model sessions. The default Node connection and an approved call through Twilio remain pending. [Structured discovery verification](../lab/docs/results/2026/11-18/gen-3660-realtime-tool-discovery.json)

`node scripts/verify-recorded-discovery.mjs` feeds ten exact archived tool arguments from the failed explorations through the current signed loopback relay. All ten were rejected before their proposed questions could be spoken. The successful archive retains its questions, expected phrases, and finish flags. Reconstructing those decisions after a fixture opening observation reproduced both scores and a stored replay. Replacing the pickup word failed its check. [Recorded relay verification](docs/results/2026/11-19/recorded-discovery-relay-verification.json)

A local integration test starts a stored replay through the app's request handler and exercises the signed WebSocket upgrade with an in-memory connection. The fixture supplies the Twilio REST response and simulated speech events. It verifies the call ID, final transcripts, and clean close without a provider key or a network listener. [Relay integration test](test/app.test.mjs)

Phone QA waits for the signed relay setup and matching Twilio REST call ID before it starts speech or model discovery. Two Safari runs opened three parallel Realtime sessions each against fictional replies. Both runs scored zero passing trajectories. The revised tool schema and proposal loop let Realtime replace two invalid proposals before speech. The original ten decisions reproduced the same outcomes in the Node job handler. A separate scripted positive control created three drafts, then refined, stored, replayed and discarded one with zero added model sessions. Sixteen tests passed. [Job and Realtime verification](docs/results/2026/11-18/phone-job-verification.json)

A local custom check used the real request handler and signed relay with simulated Twilio and Realtime peers. The app rejected an early finish and a question that supplied an expected phrase before sending speech. It scored against the operator’s phrases even when Realtime proposed a different answer. The failed call produced no draft. The passing call produced a stored trajectory that replayed with zero additional model sessions. [Custom check regression test](test/app.test.mjs)

The extended signed-relay fixture used an opening observation to learn about a fictional morning pass, then passed a separately scored question about its start time. The app stored and replayed both turns with zero additional model sessions. An observation-only trajectory failed validation, and the result renderer displayed the observation separately from the scored reply. Eighteen local tests passed. The revised ordinary discovery still awaits a live trial. [Opening observation verification](docs/results/2026/11-18/opening-observation-verification.json)

The revised live preflight stopped at endpoint resolution. Node could not open a Realtime session, and the short-lived browser credential request failed before any HTTP response. Managed approval rejected the escalated mint request. Safari loaded the credential-free fixture, and the local request configuration was removed. [Live preflight](docs/results/2026/11-18/live-observation-preflight.json)

The editor verification sent the current frontend’s Store request through the actual request handler. An observation-only edit was rejected and the draft stayed unchanged. A valid edit persisted without a telephone or model call. A late suite response left the current state and unsaved text intact. [Trajectory editor verification](../lab/docs/results/2026/11-18/gen-3660-trajectory-editor-verification.json)

The signed-relay fixture verified that a reply containing all expected phrases fails when it also contains a configured disallowed phrase. The same check passed on a valid reply, survived storage and reproduced both verdicts in replay without starting a model session. A simulated DOM exercised form submission and the failure display through the actual request handler. [Disallowed phrase verification](docs/results/2026/11-18/disallowed-phrase-verification.json)

[GEN-3660](https://app.notion.com/p/41ba1ee8bd0680e3889dcc61a28a0df5) · [Twilio Conversation Relay](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages) · [OpenAI Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)
