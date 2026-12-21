# Project Rules
- Stack: Next.js, Tailwind, deployed on Vercel. Do not add new libraries without asking.
- Brand: Felicity Properties, Dubai. Clean, expensive-looking. No emojis in UI. No gold/renders look.
- Name spelling on branding: Muhannad. Company: Felicity Properties, RERA ORN 33951.
- Mobile-first. Test every change at 390px width AND fullscreen before saying done.
- Never claim "verified live" without checking the actual deployed page.
- Small changes only: touch the fewest files possible. Do not refactor unrelated code.
- Before coding: restate the task in 3 lines, list files you will touch, then wait if anything is unclear.
- After coding: run build/lint, report exactly what changed and how you tested it.
- If a request is ambiguous, ask ONE question with options instead of guessing.
- Before finishing, review your own work like a separate QA agent: match every MUST HAVE, mobile 390px check, anything broken nearby, fix problems before reporting done.

## Prompt system (how Mouhannad briefs you)
Expect tasks in this formula. If a line is missing and you would have to guess, ask ONE question with options instead of guessing — guessing burns usage on rebuilds.
```
TASK: [one sentence, what to build/change]
PAGE/FILE: [exact page or "find it"]
LOOK: [reference link or description, colors, style]
MUST HAVE: [bullet list, max 5]
MUST NOT: [what to avoid]
DONE WHEN: [how we know it works, e.g. "button works on mobile, no layout break"]
CONSTRAINTS: [don't touch X, keep Y as is]
```
Example:
```
TASK: Add a distress deals section to the homepage
PAGE/FILE: app/page.tsx
LOOK: dark, clean, rose-gold accents, like offplandistress.com cards
MUST HAVE: 3 deal cards, price vs original price, DM DEAL button
MUST NOT: no emojis, no stock photos, don't change the header
DONE WHEN: section shows on mobile 390px, cards stack, button links to Instagram
CONSTRAINTS: reuse existing card component
```

## Usage-saving rules
1. Big task: plan first, don't code until Mouhannad approves the plan. A plan costs almost nothing; a wrong build costs 10x.
2. One task per session. Finish, commit, start fresh.
3. Point at exact files; do not re-read or describe the whole site unless needed.
4. A screenshot + one sentence is a valid bug report — work from it, don't ask for essays.
5. Never "improve" things Mouhannad didn't ask about. Respect MUST NOT / don't-touch lines exactly.
6. Batch small fixes from one numbered list in one pass.
7. Golden rule: if you would have to guess, the prompt is missing a line — ask for that line, save the rebuild.

## Review-agent step (before reporting done)
Review your own work like a separate QA agent:
1. Does it match every MUST HAVE? 2. Mobile 390px + fullscreen check. 3. Anything broken nearby?
4. List problems found and fix them before reporting done.
