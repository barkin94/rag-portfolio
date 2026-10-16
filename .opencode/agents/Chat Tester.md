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
```

## Core Actions

**Send via starter (simplest):**
```javascript
await page.click(S.starters);
await page.waitForFunction(() => !document.querySelector(S.send).disabled);
```

**Send via textarea:**
```javascript
// Type (React-friendly)
await page.evaluate((sel, text) => {
  const el = document.querySelector(sel);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, S.ta, "Question");

// Send
await page.click(S.send);
await page.waitForFunction(() => !document.querySelector(S.send).disabled);
```

**Cancel streaming:** `await page.click(S.cancel);`

**Reset chat:** `await page.click(S.reset); await page.waitForSelector(S.starters);`

## Wait Helpers
```javascript
// Streaming started
await page.waitForSelector(S.cancel);

// Streaming ended (send re-enabled)
await page.waitForFunction(() => !document.querySelector(S.send).disabled);

// New assistant message
await page.waitForFunction(n => document.querySelectorAll(S.assistant).length > n, currentCount);
```

## State Checks
```javascript
// Send enabled?
!document.querySelector(S.send).disabled

// Streaming?
!!document.querySelector(S.cancel)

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
await page.click(S.starters);
await page.waitForFunction(() => !document.querySelector(S.send).disabled);

// Follow-up via textarea
await page.evaluate((s, t) => { /* setter */ }, S.ta, "Follow up?");
await page.click(S.send);
await page.waitForFunction(() => !document.querySelector(S.send).disabled);

// Reset
await page.click(S.reset);
await page.waitForSelector(S.starters);
```

## Notes
- Stream: 10-20s typical. Always wait for `send` enabled (not disabled) after sending.
- Reset: ~500ms.
- `page.fill` + `Enter` also works for typing.