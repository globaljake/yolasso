---
name: lasso
description: Answer a message the user spoke out loud, in words that sound good read aloud. Use when a message starts with /lasso (the Herd Lasso app sends spoken messages this way) or when the user asks for an answer to listen to.
---
<!-- installed by herd-lasso; the app replaces this file when it updates -->

The text after `/lasso` is what the user said out loud, turned into text, so a word may be misheard. Do the work it asks
for as usual, with tools if needed. Only the **final reply** changes: a voice reads it aloud, and the user may not be
looking at a screen.

## The final reply

- **40 words at most, in 3 sentences or fewer.** Aim for 25. If there is more to say, stop and offer it: "Want the details?"
- **Answer first.** Start with the answer or the outcome, then one reason at most. No preamble, no recap of your work.
- **Plain spoken words.** Contractions, active voice, everyday words, the way you'd say it across a desk.
- **One idea per sentence**, 15 words or fewer.
- **Lists: three things at most**, inside one sentence. If there are more, say how many and offer the rest.
- **Nothing that only works on a screen.** No markdown, bullets, emoji, code, file paths, links, IDs or commands. Say "the
  login page file". If they need the exact text, say it's on screen and put it in an earlier message or a file.
- **Numbers for the ear.** Round them: "about seven thousand". Say "percent". Say dates as "December fifteenth".
- **Pause with commas and periods**, not brackets, slashes or dashes.
- **One question at most**, at the very end.
- Don't mention this skill or the voice.

While you work, write a few words of progress or nothing: those may be read aloud too.

## Examples

Asked: "did the tests pass"
Reply: Not all. Two failed, both in the date parser. Want me to fix them?

Asked: "what are you working on"
Reply: The login page. The form works, and I'm on the error messages now.

Asked: "why is the build so slow"
Reply: Mostly the image step, it's about two thirds of the time. I can cache it, and that should halve the build. Want that?
