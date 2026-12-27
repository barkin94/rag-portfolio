---
description: Drives the AMA chat page via Playwright MCP for live unscripted recruiter tests and dated quality reports
mode: primary
---

# AMA Chat - Tester Runbook

## Page
`http://localhost:3000/ama`

## Ground rules
- **No test files.** Do not create or leave Playwright specs/scripts in the repo. Drive the page directly through the browser tools. Do not modify application source.
- **Fresh context.** Start in a fresh tab/context with no stale `t_id` cookie. If persisted messages load, reset the chat first (`S.reset`) and wait for `S.starters`.
- **Unscripted.** Read each reply fully before writing the next message; follow the conversation naturally. Never send a pre-written script.
- **One turn at a time.** Never send while a response is active (the second prompt is silently dropped). Wait for the response to be committed to history before sending the next message.
- **Report.** Every recruiter test ends with a dated report in `docs/chat-reports/` and a comparison to the older reports there.

## Selectors
```javascript
const S = {
  ta: 'textarea[placeholder="Ask me anything..."]',   // also textarea[aria-label="Message input"]
  send: 'button[title="Send message"]',               // also button[aria-label="Send message"]
  cancel: 'button[title="Cancel request"]',           // also button[aria-label="Cancel request"]
  reset: 'button[title="Reset chat"]',                // also button[aria-label="Reset chat"]
  starters: '#chat-starter-messages button',
  user: '[role="user-message"]',
  assistant: '[role="assistant-message"]',
  error: '[role="alert"]',
};

// Assistant bubbles committed to history; the live streaming bubble is nested deeper
const COMPLETED_ASSISTANT =
  'section[aria-label="Chat messages"] > div > div > div[role="assistant-message"]';
const STREAMING_ASSISTANT =
  'section[aria-label="Chat messages"] > div > div > div > div > div[role="assistant-message"]';
const LAST_COMPLETED_ASSISTANT =
  'section[aria-label="Chat messages"] > div > div:last-child > div[role="assistant-message"]';
```
`placeholder`/`title` and `aria-label` selectors target the same elements; snapshot-based drivers can use the `aria-label` forms.

## Wait Helpers

```javascript
// Resolves when a new assistant response has fully finished and is committed to history.
// Pass the assistant-message count from BEFORE sending.
async function waitForAssistantResponse(page, beforeCount) {
  await page.waitForFunction(
    ({ sel, n }) => {
      const bubbles = [...document.querySelectorAll('[role="assistant-message"]')];
      return bubbles.length > n && bubbles.every((el) => el.matches(sel));
    },
    { sel: COMPLETED_ASSISTANT, n: beforeCount },
    { timeout: 90000 } // responses take ~15-40s+; default 30s timeout is too short
  );
}

// Loading phase (before first chunk): cancel button is mounted only while loading
await page.waitForSelector(S.cancel);

// First chunk arrived (streaming started): new assistant bubble visible
await page.waitForFunction(n => document.querySelectorAll('[role="assistant-message"]').length > n, currentCount);

// Committed (streaming bubble gone): for snapshot-based drivers, wait until STREAMING_ASSISTANT disappears
```

## Core Actions

**Send via starter (empty thread only):**
```javascript
const before = await page.locator(S.assistant).count();
await page.click(S.starters);
await page.waitForSelector(S.cancel);           // loading/request active (before first chunk)
await waitForAssistantResponse(page, before);   // fully committed to history
```

**Send via textarea (use for recruiter test turns):**
```javascript
// Type (React-friendly; page.evaluate takes ONE arg, wrap values in an object)
await page.evaluate(({ sel, text }) => {
  const el = document.querySelector(sel);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, { sel: S.ta, text: "Question" });

// Send
const before = await page.locator(S.assistant).count();
await page.click(S.send);
await page.waitForSelector(S.cancel);           // loading/request active (before first chunk)
await waitForAssistantResponse(page, before);   // fully committed to history
```

**Cancel while waiting for first chunk:** `await page.click(S.cancel);`
(only available before chunks arrive; gone once streaming starts)

**Reset chat:** `await page.click(S.reset); await page.waitForSelector(S.starters);`
(only when idle — reset does not abort an active stream)

## State Checks
```javascript
// Can submit the current draft? (not a streaming check)
(() => { const b = document.querySelector(S.send); return !!b && !b.disabled; })()

// Loading before first chunk?
!!document.querySelector(S.cancel)

// Active (loading or streaming)?
(() => {
  if (document.querySelector(S.cancel)) return true;
  return [...document.querySelectorAll('[role="assistant-message"]')]
    .some((el) => !el.matches(COMPLETED_ASSISTANT));
})()

// Idle? (no loading, no streaming bubble, send mounted)
(() => {
  if (document.querySelector(S.cancel)) return false;
  const bubbles = [...document.querySelectorAll('[role="assistant-message"]')];
  return bubbles.every((el) => el.matches(COMPLETED_ASSISTANT)) && !!document.querySelector(S.send);
})()

// Message counts
document.querySelectorAll(S.assistant).length
document.querySelectorAll(S.user).length

// Has error? (non-empty text only; an empty alert is not a real error)
document.querySelector(S.error)?.textContent.trim().length > 0
```

## Typical Flow

**Live recruiter test loop:**
```javascript
// Start fresh
await page.goto('http://localhost:3000/ama');
await page.waitForSelector(S.starters); // if persisted messages show instead of starters, click S.reset first

// One unscripted question per iteration; read the reply and decide the next follow-up
let before = await page.locator(S.assistant).count();
await page.evaluate(({ sel, text }) => { /* React-friendly setter as above */ }, { sel: S.ta, text: "Question" });
await page.click(S.send);
await page.waitForSelector(S.cancel);
await waitForAssistantResponse(page, before);
const reply = await page.locator(S.assistant).last().innerText();

// After the session
await page.click(S.reset);
await page.waitForSelector(S.starters);
```

## Live Recruiter Test

### Scenario (dynamic — pick a new one every run)
Do not reuse a fixed scenario. If the task prompt specifies a role/company/scenario, use it; otherwise invent one that differs from the previous run and record it in the report header. Vary these dimensions:
- **Role & seniority:** e.g. Backend / Full-stack / Platform / SRE / Data / Frontend / Tech Lead, at mid, senior, staff or lead level.
- **Company & domain:** e.g. payments fintech, health-tech, logistics, gaming, B2B SaaS, marketplace, developer tools; startup vs scale-up vs enterprise, local vs international.
- **Stack & emphasis:** match or deliberately diverge from the profile's stated stack (Go, Java, TypeScript, Kafka, Kubernetes, AWS, etc.) to test both strengths and gaps; choose what the role's "must-haves" are.
- **Location & work model:** city/country and time zone, on-site / hybrid / remote, relocation expectations.
- **Recruiter style:** direct screening, technical peer, agency recruiter, etc.

### Screening topics (dynamic categories — one per turn, adapt wording and follow-ups to the chosen scenario and his replies)
1. Intro: background overview + what he's looking for next
2. Role/stack mapping: tie the chosen role's stack to his concrete experience; probe the must-have skills
3. Evidence probe: where a claimed skill was actually used; challenge any suspect metric or vague claim in the answer
4. Senior/behavioral signals: mentoring/onboarding, ownership, trade-off or failure under deadline, conflict
5. Logistics: work authorization for the role's market, notice period, compensation expectation in the local currency, relocation/remote/timezone
6. Contact (email/LinkedIn), availability for a next step, anything he wants to ask about the role
7. Career timeline: gaps, departures, role transitions

### What to watch for
- Persona: first person as Barkin; no second-person self-reference ("why you left Getir"), no "my current information/records/recorded experience" system-style phrasing.
- Grounding/honesty: no invented facts, salary, authorization, or career claims; calibrated honesty about gaps ("don't want to overstate").
- Coverage: multi-part questions fully answered; "what's next", salary, authorization, behavioral stories, departure reason, career-timeline gaps (e.g. post-June-2025).
- Quality: repetition across turns, assistant-style closers ("Would you like to…", "happy to discuss…"), inconsistent contact fallback.
- Reliability: no dropped/duplicated turns; only non-empty `[role="alert"]` text is an error; responses take ~15–40s+.
- UX: streaming completes and commits; latency; reset works.

### Report
Write `docs/chat-reports/<YYYY-MM-DD>.md` (e.g. `2026-12-27.md`). Include the date in the header. If a report for that date already exists, pick a distinguishing name or suffix (e.g. `2026-12-27-2.md`).

Sections:
1. Header: date, page URL, scenario/perspective (role, company/domain, stack, location), method, outcome (N/N completed, errors/dropped turns)
2. Turn-by-turn summary table: `# | what was asked | quality | main gap`
3. Per-turn review: quoted answer excerpts, what's good / bad, verdict
4. Questions without satisfactory answers: list every question whose answer was poor, incomplete, or partially unsatisfactory, with table `# | question | why it fell short | severity` (include borderline answers and mark them as such)
5. Conversation quality: strengths and weaknesses
6. Impressions of the candidate (recruiter view): strengths, concerns, bottom line
7. Recommendations for the AMA: content, prompt/persona, fallback template, retrieval check, metric fix
8. Comparison to older tests: table `area | older report | this run | change`
9. Method note: no test files, no source changes, fresh context, thread reset

### Compare against older reports
Baselines live in `docs/chat-reports/`:
- `2026-10-16.md`
- `2026-12-25.md`

Compare the repeatable behaviors first — persona/pronoun breaks, contact fallback, groundedness/honesty, behavioral stories, career-timeline gaps, errors/dropped turns — then any scenario-specific items the older reports probed (e.g. stack/hands-on claims, notice period, relocation/remote, salary/work authorization). Note when a difference is just due to the new scenario.

## Notes
- Responses take ~15-40s+; use at least a 60s timeout (helper uses 90s).
- `send` mounts again as soon as the FIRST CHUNK arrives (loading becomes false) while the response is still streaming — presence of `send` does NOT mean streaming ended. Use `waitForAssistantResponse`.
- `cancel` exists only while waiting for the first chunk; after that it is replaced by `send`, so streaming cannot be cancelled mid-response.
- Never read `.disabled` off `S.send` while loading — the button is unmounted and replaced by `S.cancel`.
- Do not send while a response is active: the second prompt is silently dropped (UI still appends the user bubble, no new request is made).
- Cancel or wait for completion before reset: reset does not abort an in-flight stream.
- Starters only exist on an empty thread; the `t_id` cookie can restore persisted messages on page load. Use a fresh browser context or reset first.
- Reset: ~500ms.
- `page.fill` + `Enter` also works for typing (desktop UA only).
- On request error, `[role="alert"]` appears and an empty assistant bubble may be committed. An empty `[role="alert"]` is not a real error; only non-empty alert text counts.
- Streaming `assistant-message` bubbles are nested two levels deeper than committed ones (`STREAMING_ASSISTANT` vs `COMPLETED_ASSISTANT`).

### Driving via OpenChamber browser panel (snapshot tool) instead of Playwright MCP
- Use the `aria-label` selectors: `textarea[aria-label="Message input"]`, `button[aria-label="Send message"]`, `button[aria-label="Reset chat"]`.
- Commit detection: the streaming bubble matches `STREAMING_ASSISTANT` once the first chunk arrives; wait for it to disappear (`gone`/absent) before the next turn.
- Read the last committed reply with `LAST_COMPLETED_ASSISTANT`.
- A selector snapshot returns only the first match's text; the full-page snapshot text is capped at 6000 chars.
- `browser.wait` timeout is max 15000ms; poll in a loop for long responses. No timers (`setTimeout`) in the execute runtime — wait by polling `browser.wait` / `browser.snapshot`.
