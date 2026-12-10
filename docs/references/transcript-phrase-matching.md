# Match phrases in finalized transcripts

The relay admits a finalized prompt for each spoken question. During
discovery, the first proposed check must be grounded in earlier
finalized replies. During replay, the stored phrases are checked
against each new finalized reply. Both paths use the same matcher.
The planner preview can be shorter than the text used for matching.
[Full observation and preview boundary](../../README.md#ground-the-first-check-in-complete-replies)

## From text to matching tokens

Begin with Unicode compatibility normalization (NFKC), then apply
JavaScript's default lowercase conversion. Compatibility normalization
can turn a stylized capital into an ordinary capital, so the order
matters. Read runs of letters and numbers as tokens and retain the
combining marks within them. A token starts with a letter or number.
Punctuation and other separators serve as token boundaries. A phrase
matches a contiguous sequence of full tokens.
[Unicode normalization](https://www.unicode.org/reports/tr15/) · [Unicode text segmentation](https://www.unicode.org/reports/tr29/)

| Final reply contains | Check expects | Matches | Reason |
| --- | --- | --- | --- |
| `𝕄orning Pass` | `morning pass` | Yes | NFKC first turns `𝕄` into `M`. |
| `कला` | `कल` | No | The ending vowel sign is part of the word. |
| `नै बजे` | `नौ` | No | The words have different vowel signs. |
| `Cafe` plus a combining acute accent | `CAFÉ` | Yes | The composed and decomposed spellings normalize together. |
| `Café` | `cafe` | No | The accent stays part of the token. |

Dropping all marks would collapse both Hindi examples into apparent
matches. Requiring a letter or number at the start of a token means
a mark by itself cannot form a scoring phrase. The tokenizer defines
boundaries for literal checks. Dictionary segmentation and
locale-specific case folding are outside this rule. A matching phrase
establishes what the transcript contains. The accuracy of the
transcription is a separate question.

## Follow a check through discovery and replay

The scripted relay sends `कल` as an interim fragment and `कला` in the
finalized observation. The planner first proposes a check for `कल`.
Phone QA asks the planner to revise it before the question is spoken.
A check for `कला` and `morning pass` then passes. Replaying the stored
check with both expected phrases and the disallowed `कल` fails, and
the report records the disallowed match.
[Relay scenario](../../test/transports.test.mjs) · [Lab verification](../../../lab/docs/results/2026/11-20/phone-qa-unicode-phrases.md)

```sh
node --test --test-name-pattern 'phrase matching normalizes|grounds multilingual checks' \
  test/trajectory.test.mjs test/transports.test.mjs
```

## Validate a replay before admitting calls

Replay uses a finite sequence of stored questions and checks. Discovery
uses a planner to decide what to ask. An omitted trajectory argument in the
transport selects discovery. A selected replay record therefore has to
supply a valid trajectory before the job can pass it to the transport.

For example, suppose an operator selects stored checks A and B and leaves
discoveries at zero. A has a valid question and expected reply. B is marked
stored but its file is missing `steps`. Forwarding the missing field can
turn B into a discovery call. Validating A and B together returns an error
before the call hold or either call is created. The operator can replace
B's steps and rerun both cases. An observation-only trajectory also fails
admission because it supplies no verdict.

Storage and replay use the same trajectory validator. The call queue
validates any directly supplied replay before making the call request.
At the relay, an explicit invalid value such as `null` remains a replay
input error. A valid replay speaks its stored turns and grades the new
finalized replies.
[Request and transport checks](../../test/app.test.mjs) · [Lab verification](../../../lab/docs/results/2026/11-25/phone-replay-admission.md)
