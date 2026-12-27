---
name: ama-chat-test
description: Drive the AMA chat page (http://localhost:3000/ama) via a small Playwright daemon for live unscripted recruiter tests and dated quality reports in docs/chat-reports/. Use when testing the AMA page, running recruiter simulations, inspecting chat behavior, or writing a dated chat-report.
metadata:
  opencode/autoinvoke: false
---

# AMA Chat Test

```bash
D=.opencode/skill/ama-chat-test/scripts/ama-driver.mjs
node "$D" start                   # start daemon + fresh browser context
node "$D" send "Question text"    # send prompt and wait for reply
node "$D" starter 1               # click starter button N
node "$D" cancel "Prompt text"    # send then cancel during loading
node "$D" reset                   # clear thread (idle only)
node "$D" state                   # inspect current state
node "$D" stop                    # close browser/daemon after the run
```

Each call prints one JSON line; prompt replies are in `reply`.

## Rules

- **No test files / no source changes.** Do not add per-run Playwright specs/scripts to the repo or modify app source.
- **Fresh context.** Run `start` first and wait for starters before turn 1.
- **Unscripted.** Read each reply in full before writing the next question; never send a pre-written script.
- **One turn at a time.** Wait for each JSON reply before sending the next prompt. Check `state` if unsure.
- **Report every test** in `docs/chat-reports/<YYYY-MM-DD>.md` (suffix `-2`, `-3`, … if the date exists) with a comparison to older reports.

## Live recruiter test

Create a distinct recruiter each run (or use one given in the task): a specific role and seniority, company stage/domain/scale, location and work model, and a recognizable personality, communication style, and hiring motivation. Give them real current needs and priorities, aligned with recent trends in their market and tech stack. Record the persona and scenario in the report header.

Let the conversation grow out of that person's needs rather than a fixed script or order. Probe whatever matters to them — background and motivation, fit against the role's must-haves, concrete evidence for claims, seniority and collaboration, logistics and constraints, contact and next steps, timeline and gaps — and follow up on vague, evasive, or inconsistent answers. Vary the depth and number of turns to fit the persona.

Watch for: first-person persona as Barkin (no second-person breaks like "why you left Getir", no "my current information/records"); grounding/honesty (no invented facts/salary/authorization/career claims; calibrated gaps); multi-part coverage of the recruiter's actual questions; repetition/closers ("Would you like to…", "happy to discuss…") and inconsistent contact fallback; reliability (no dropped/duplicated turns, non-empty alert only); UX (streaming completes/commits, latency, reset works). Assistant replies render as plain text; markdown/autolink behavior is observable.

## Report template

`docs/chat-reports/<date>.md` sections in order:
1. Header: date, page URL, scenario/perspective, method, outcome (N/N completed, errors/dropped turns).
2. Turn-by-turn table: `# | what was asked | quality | main gap`.
3. Per-turn review: quoted excerpts, good/bad, verdict.
4. Questions without satisfactory answers: table `# | question | why it fell short | severity`; include borderline answers as borderline. Satisfactory ones may be summarized.
5. Conversation quality: strengths and weaknesses.
6. Impressions of the candidate (recruiter view): strengths, concerns, bottom line.
7. Recommendations for the AMA: content, prompt/persona, fallback template, retrieval check, metric fix.
8. Comparison to selected older report(s): table `area | older report | this run | change`.
9. Method note: no test files, no source changes, fresh context, thread reset.

Before doing anything else, ask the user which report file(s) to compare against; do not choose a baseline yourself. Once provided, compare repeatable behaviors first (persona/pronoun breaks, contact fallback, groundedness/honesty, behavioral stories, career-timeline gaps, errors/dropped turns), then scenario-specific items (stack/hands-on claims, notice, relocation/remote, salary/authorization); note when a difference is due to the scenario.

## Recovery

If the driver fails or the page changes, check `/tmp/opencode/ama-driver.log` and verify `http://localhost:3000/ama` is up; if unfixable in-session, fall back to OpenChamber browser tools without adding repo scripts. Finish with `reset`, then `stop`.
