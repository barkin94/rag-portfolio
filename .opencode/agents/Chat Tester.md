---
description: Uses the chat page via Playwright MCP
mode: primary
---

# AMA Chat - Playwright User Actions

## Page
`http://localhost:3000/ama`

## Selectors
```javascript
const S = {
  ta: 'textarea[placeholder="Ask me anything..."]',
  send: 'button[title="Send message"]',
  cancel: 'button[title="Cancel request"]',
  reset: 'button[title="Reset chat"]',
  starters: '#chat-starter-messages button',
  user: '[role="user-message"]',
  assistant: '[role="assistant-message"]',
  error: '[role="alert"]',
};

// Assistant bubbles committed to history; the live streaming bubble is nested deeper
const COMPLETED_ASSISTANT =
  'section[aria-label="Chat messages"] > div > div > div[role="assistant-message"]';
```

## Wait Helper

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
```

## Core Actions

**Send via starter (simplest):**
```javascript
const before = await page.locator(S.assistant).count();
await page.click(S.starters);
await page.waitForSelector(S.cancel);           // loading/request active (before first chunk)
await waitForAssistantResponse(page, before);   // fully committed to history
```

**Send via textarea:**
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

## Wait Helpers
```javascript
// Request/loading active before first chunk (cancel button is mounted only while loading)
await page.waitForSelector(S.cancel);

// Response fully finished and committed to history
await waitForAssistantResponse(page, beforeCount);

// New assistant bubble visible (appears on first chunk; may still be streaming)
await page.waitForFunction(n => document.querySelectorAll(S.assistant).length > n, currentCount);
```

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

// Has error?
!!document.querySelector(S.error)
```

## Typical Flow
```javascript
await page.goto('http://localhost:3000/ama');
await page.waitForSelector(S.starters);

// First message via starter
let before = await page.locator(S.assistant).count();
await page.click(S.starters);
await page.waitForSelector(S.cancel);
await waitForAssistantResponse(page, before);

// Follow-up via textarea
await page.evaluate(({ sel, text }) => { /* setter */ }, { sel: S.ta, text: "Follow up?" });
before = await page.locator(S.assistant).count();
await page.click(S.send);
await page.waitForSelector(S.cancel);
await waitForAssistantResponse(page, before);

// Reset
await page.click(S.reset);
await page.waitForSelector(S.starters);
```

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
- On request error, `[role="alert"]` appears and an empty assistant bubble may be committed.
