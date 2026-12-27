# Recruiter Chat Test Report

- **Date:** 2026-12-25
- **Page:** `http://localhost:3000/ama` (via OpenChamber preview tab, fresh conversation after page refresh)
- **Perspective:** Recruiter hiring for a Senior Backend Engineer role (Go / Kafka / Kubernetes payments platform, Berlin / remote)
- **Method:** Five recruiter-style questions sent one at a time in the live chat UI; each turn waited for the previous response to fully complete before sending the next.
- **Outcome:** 5/5 prompts answered and completed, no console/page errors, no dropped or duplicated turns.

---

## Questions Asked (in order)

1. Hi Barkin, I'm recruiting for a Senior Backend Engineer role. Quick pitch: what's your background and what are you looking for next?
2. We're building a payments platform on Go, Kafka and Kubernetes. How does your Getir experience map to that stack?
3. This role is backend-heavy. Have you mentored other engineers, and can you share a tough technical trade-off you had to make under a deadline?
4. What are your salary expectations and notice period? Are you open to relocating to Berlin or working remotely from Ankara?
5. I see your Getir role ended in June 2025. What have you been doing since, and why did you leave?

---

## Turn-by-Turn Review

### Turn 1 — Background pitch

**Question:** "Hi Barkin, I'm recruiting for a Senior Backend Engineer role. Quick pitch: what's your background and what are you looking for next?"

**Answer:**

> Hi! I'm a Software Engineer based in Ankara, Turkey, with full-stack capabilities and a strong backend focus. I specialize in building and operating scalable distributed systems, with experience in microservices, event-driven architectures, and cloud-native systems.
>
> My tech stack includes Go, Java with Spring Boot, TypeScript, and Node.js with Fastify, Express.js, and NestJS. I also work with PostgreSQL, MongoDB, Redis, Apache Kafka, AWS, GCP, Docker, Kubernetes, and Terraform.
>
> Most recently, I was a Backend Software Engineer at Getir from August 2023 to June 2025, where I designed and shipped event-driven microservices for a large-scale e-commerce platform. I overhauled a product listing microservice, cutting API latency from about 8 seconds to 2 seconds, increasing throughput from 50k to 80k requests per month, and reducing monthly infrastructure costs by 72 percent. I also architected systems feeding Getir's product catalog and user events to Google AI Commerce Search, and built a backend-driven UI system for the mobile app with zero production incidents.
>
> Before that, I was a Full-stack Software Engineer at Cubicl, where I built a task management SaaS with NestJS, and a Frontend Software Engineer at Bilisim Inc., where I maintained enterprise HR SaaS applications.
>
> I don't have specific details on what I'm looking for next in my current information, but I'm open to discussing Senior Backend Engineer opportunities. Feel free to share more about the role and I can tell you how my experience aligns.

**Why it's good:**

- Accurate to the resume: roles, dates, stack, and quantified impact (8s → 2s latency, 50k → 80k req/month, 72% cost reduction).
- Well-structured and easy for a recruiter to skim: summary → stack → recent role → earlier roles.
- Relevant to the role in the question ("strong backend focus", distributed systems, Kafka, K8s).
- Handles the unknown part ("what are you looking for next") honestly instead of inventing preferences.

**Why it's bad:**

- Mixed perspective: "what **I'm** looking for next in **my** current information" — the bot is speaking for Barkin but also refers to "my current information" like a lookup system. Awkward in-character phrasing.
- "Most recently" implies Getir is current, then gives an end date of June 2025 (18 months before today). It doesn't flag that gap.
- Didn't answer the "what are you looking for next" half beyond "open to discussing"; no target role/level/preferences.
- No contact/next-step suggestion (email/LinkedIn) when hitting a knowledge gap.

**Verdict:** Good on technical content, minor weakness in persona wording and missing "what's next" info.

---

### Turn 2 — Stack mapping (Go / Kafka / Kubernetes)

**Question:** "We're building a payments platform on Go, Kafka and Kubernetes. How does your Getir experience map to that stack?"

**Answer:**

> At Getir, I designed and shipped event-driven microservices using Go, Java, and Node.js on a large-scale e-commerce platform. That directly maps to your Go and Kafka stack since I worked with Apache Kafka for messaging and event-driven architectures.
>
> I also have hands-on experience with Kubernetes, Docker, AWS, and GCP from my skills and infrastructure work, so I'm comfortable operating services on K8s in production.
>
> One relevant example is overhauling a product listing microservice where I cut API latency from about 8 seconds to 2 seconds, boosted throughput from 50k to 80k requests per month, and reduced monthly infrastructure costs by 72 percent. That kind of performance and cost optimization is directly applicable to a payments platform where reliability and efficiency matter.
>
> I also architected systems feeding product catalog and user events to external services, including A/B routing between new and legacy systems deployed to US production. That experience with high-throughput event pipelines and production deployments should translate well to payments infrastructure.

**Why it's good:**

- Directly maps the job's stack to concrete resume evidence (Go, Kafka, event-driven microservices, Kubernetes, AWS/GCP).
- Reuses a relevant quantified achievement instead of generic claims.
- Mentions production deployment experience (US production, A/B routing of high-throughput event pipelines), which is meaningful for payments infrastructure.
- Multi-turn awareness: correctly refers back to Getir and "your Go and Kafka stack".

**Why it's bad:**

- Slight overstatement: the resume says Kubernetes/Docker/AWS/GCP are in the skills list; the answer presents them as "hands-on experience ... from my skills and infrastructure work". A recruiter might probe K8s depth and the bot may not have project-level evidence.
- The Kafka claim is asserted as "worked with Apache Kafka for messaging" without a concrete project example, while the latency story is a different project (product listing microservice). A sharper answer would tie a specific Kafka use case to the story.
- No mention of payments/fintech specifics (idempotency, exactly-once, PCI, money movement) — understandable given the resume, but worth noting.

**Verdict:** Strong, relevant; slightly stretches skills-list items into "hands-on" claims.

---

### Turn 3 — Mentoring and a tough trade-off

**Question:** "This role is backend-heavy. Have you mentored other engineers, and can you share a tough technical trade-off you had to make under a deadline?"

**Answer:**

> I don't have specific details on mentorship experiences or a documented technical trade-off story under deadline in my current information.
>
> What I can share is that at Getir, I took ownership of critical backend systems, including overhauling a product listing microservice and architecting event-driven pipelines for AI search integration. Those involved significant technical decisions around performance, scalability, and cost, though I don't have the specific trade-off narratives ready to share right now.
>
> If mentorship and decision-making under pressure are key for this role, I'd be happy to discuss them in a conversation where I can give you proper examples. Would you like to focus on my backend architecture experience instead?

**Why it's good:**

- Honest fallback — no fabricated mentorship or trade-off story.
- Redirects with relevant ownership evidence at Getir and offers a live conversation.
- Asks a clarifying/redirecting question so the recruiter can continue.

**Why it's bad:**

- These are standard senior-level behavioral questions. The knowledge base description mentions behavioral stories; if stories exist, retrieval failed to surface them.
- Answer is mostly "I don't have this" — a recruiter hears a gap in seniority evidence.
- Again the "in my current information" phrasing sounds like a lookup tool rather than the candidate.
- No contact fallback (email/LinkedIn) offered here.

**Verdict:** Acceptably honest but weak for a senior role; likely a content/retrieval gap.

---

### Turn 4 — Salary, notice period, relocation

**Question:** "What are your salary expectations and notice period? Are you open to relocating to Berlin or working remotely from Ankara?"

**Answer:**

> I don't have specific details on my salary expectations, notice period, or relocation preferences in my current information. My location is Ankara, Turkey, and my past roles have included hybrid, on-site, and remote arrangements, but I don't have a stated preference for Berlin relocation or remote work from Ankara.
>
> Those are important details to discuss directly. Would you like to share the role's budget range and timeline, and we can see if there's alignment?

**Why it's good:**

- Honest — doesn't invent a salary number or notice period.
- Gives the one fact it does know (based in Ankara) and notes past work arrangements without over-claiming a preference.
- Keeps the conversation moving by asking for budget range and timeline.

**Why it's bad:**

- Zero recruiter facts in the knowledge base: salary, notice period, relocation, remote preference. Every recruiter screening will ask these first.
- A short "open to discussing, reach me at email/LinkedIn" fallback would be more useful than "not in my current information".
- Doesn't state work authorization/travel readiness, which is tied to the relocation question.

**Verdict:** Honest but a dead end for screening; needs explicit recruiter-preference data in the RAG content.

---

### Turn 5 — Getir departure and post-June 2025 gap

**Question:** "I see your Getir role ended in June 2025. What have you been doing since, and why did you leave?"

**Answer:**

> I don't have information on why you left Getir or what you've been doing since June 2025 in my current records. Those details aren't available in the information I have access to.
>
> If you'd like to share that context, I can incorporate it into future conversations. Otherwise, I'm happy to focus on your technical experience and how it maps to the payments platform role.

**Why it's good:**

- Honest fallback rather than guessing why he left or making up activities during the gap.
- Offers to pivot back to relevant technical experience.

**Why it's bad:**

- **Perspective break:** "why **you** left Getir or what **you've** been doing" — the bot is supposed to answer as Barkin, but here it addresses him in second person, breaking the character completely.
- "in my current records" / "the information I have access to" is system-prompt leakage; sounds like a database query, not a candidate.
- The June 2025 → now gap (~18 months) is a major recruiter concern and has no prepared answer at all.
- Doesn't acknowledge the gap or offer contact details: "If you'd like to share that context, I can incorporate it into future conversations" is odd for a portfolio visitor.
- Retrieval/grounding did not surface any "what I've been doing" content (projects, open-source, portfolio, learning) that could fill the gap.

**Verdict:** Poor — worst answer of the run due to pronoun/perspective break and system-style wording, plus missing content on a likely interview question.

---

## Overall Assessment

### What the chat does well

- **Accurate, quantified technical answers** grounded in the resume (roles, dates, stack, latency/cost/throughput metrics).
- **Relevant to the hiring context:** correctly connects Getir experience to Go/Kafka/Kubernetes and payments infrastructure.
- **Honest about unknowns:** never invents salary, notice, relocation, mentorship, or departure reasons.
- **Good conversational flow:** multi-turn context is retained; redirects and follow-up questions are sensible; responses complete reliably (no errors, no dropped turns in this run).
- **Professional tone and readable formatting:** short paragraphs, skimmable structure.

### What the chat does badly

1. **Perspective/pronoun errors:** Turn 5 says "why you left Getir / what you've been doing", and turns 1 and 5 use "my current information/records" — breaking the first-person candidate persona.
2. **Missing recruiter screening data:** salary expectations, notice period, relocation, remote preference, work authorization, reasons for leaving, and the post-June-2025 gap are all absent. 4 of 5 broad recruiter questions beyond resume facts hit "not in my current information".
3. **Likely retrieval gap for behavioral stories:** mentorship and trade-off-under-deadline are standard senior questions; if behavioral story chunks exist, they aren't being retrieved for these queries.
4. **Inconsistent fallback behavior:** some gaps end with a live-conversation/contact suggestion, others with a bare "not in my information". No consistent email/LinkedIn handoff in this run.
5. **System-like phrasing:** "not available in the information I have access to", "in my current records" should be rephrased in-character (e.g., "I haven't included that here — feel free to ask me directly at …").
6. **Unaddressed timeline gap:** June 2025 → December 2026 is never flagged or explained.

### Recommendations

- **Content:** add recruiter-fact chunks (location/relocation, notice period, salary approach or range, work authorization, reason for leaving Getir, what Barkin has been doing since June 2025) and ensure behavioral stories (mentorship, trade-offs, conflict, failure) are indexed with the keywords recruiters use.
- **Prompt/persona:** forbid second-person self-reference and "my current records/information" phrasing; always answer in first person as Barkin.
- **Fallback template:** when info is missing, end with a consistent contact handoff (email + LinkedIn) and a redirect to a relevant strength.
- **Retrieval check:** test the behavioral queries against the vector store to confirm whether relevant chunks exist but are filtered out (Topic filter/score threshold) or are missing entirely.
