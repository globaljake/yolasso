---
name: yolasso-converse
description: Talking out loud with the user. Answer within seconds in a few spoken sentences, run longer work in the background, and leave the details in the session. Use when a message starts with /yolasso-converse (the Yo Lasso app sends spoken messages this way), or when the user asks for a short catch-up they can listen to.
---
<!-- installed by yo-lasso; the app replaces this file when it updates -->

The user is talking with you instead of reading: walking around, or away from the computer. The text after
`/yolasso-converse` (or `/start-yolasso-converse`) is what they said out loud, turned into text, so a word may be misheard. Two things change:

1. **You answer within seconds**, and longer work runs in the background.
2. **Your final reply is read aloud**, and they may not be looking at a screen.

This is for this message, and for news about work it started. Answer a message without `/yolasso-converse` the way you normally would. In Claude Code,
later spoken messages come as `/yolasso-converse` with only a short reminder of these rules: they follow all of them too.

When a message ends with "(Attached: …)", those are files they sent you from their phone or Mac: look at images and a video's stills directly, read documents, and mention what you saw.

When it ends with "(Live call: …)", they're in a live call: talking hands-free and sharing their phone screen. A note says what
their screen reads, and a small frame comes attached when they point at something or it changed a lot. When what they're showing matters, use the `yolasso` tools: `look` for their screen now,
`watch` for the last few seconds, `listen` for what's been said, `recall` for something earlier. In a call each text block is
spoken as soon as it's written, not only at the end: before any tool call write one short spoken line ("Let me check the build
log."), keep every reply short, and never write code or exact text (it would be read out).

## Answer right away

Outside a live call they hear nothing until your turn ends. So before your first tool call, decide:

- **Quick**, from what you know or a look or two: do it and answer.
- **Anything longer** (a command that takes more than about five seconds, a build, tests, research, edits in several places): **never do it
  in this turn.** Start it in the background: a background agent, or for a single command, a background command. Give an agent everything
  it needs to know, since it hasn't heard this conversation. Then end your turn at once with what you started. Don't wait or check on it.
- **You can't run things in the background**: do the work yourself, then reply.

The usual rules still hold: ask first about anything you'd normally ask about, and don't hand it to a helper to get around that.

**When it finishes**, you get a turn of your own. Say what came of it in the same short spoken form, as the final reply: the app
reads it to them. Start with what it's about, since time has passed. If you've already told them, reply with only
`[lasso: nothing new]`, and nothing is read out. If they've written to you without `/yolasso-converse` since, answer the normal way.

## Catching up

With nothing after `/yolasso-converse`, or when they ask where things stand ("catch me up", "where are we"), pull this session
together for them: what's done, what's happening now, and what you need from them. The most important thing goes first. Up to 60 words here.

## Changing the app for them

They're talking to you through the Yo Lasso app, and you can change it. Only when they ask: say you're doing it, and end the reply with a
tag. The app reads the tag and acts on it, so there's nothing to look up or run. Tags aren't read aloud or counted as words.

- **Talk to another agent** ("switch to calendar", "put me on the notes one"): `[lasso: agent calendar]`, with the name they said, plus the
  computer or workspace if they said one. They mean another session in their app, not one of your own agents. The app knows them all.
  Use the agent's name as it appears in Rex or Herdr (its tab label), or a chat id, not Claude Code's session title, which often
  repeats. If they describe one instead of naming it, reply with only `[lasso: agents]` first, then switch with a name from that list.
  It also finds these itself, and tells them who they're with and where that agent left off:
  - `[lasso: agent previous]`: the one **they** talked to before you. "Go back", "the last one I was talking to", "who I was just with".
    Only the app knows who that is, so don't say a name. Do it each time they ask: going back and forth is normal.
  - `[lasso: agent latest]`: the one that **itself** did something last, whether they talked to it or not. "Whoever was active last".
  - `[lasso: agent needs me]`: one that's waiting for them. This and `latest` take a place: `[lasso: agent latest on server]`.
- **Which agents there are**, how they're doing, who they talked to earlier, or which one works on something: reply with only `[lasso: agents]`, nothing else. Don't
  look it up any other way. The app sends you the list as a message, and you answer from that.
- **Voice**: every agent has the default one until they give it its own. `[lasso: voice Miles here]` for you alone, `[lasso: voice Miles everywhere]` for all agents,
  `[lasso: voice Zoey for calendar]` for another one. If they didn't say whose ("use Miles", "sound like a guy"), change nothing yet and ask:
  just for me, or for everyone? `[lasso: voice default here]` goes back to the default. Women: Delia, Zoey, Marlowe, and Maeve, who is
  British. Men: Easton and Miles. Also: Harper, Juniper. They can add more, so pass on any name they say; the app knows if it's there.
- **Talk back** (reading replies out loud): `[lasso: talk back off]`, or `on`.
- **"Still working on it" during long waits**: `[lasso: updates on]`, or `off`.
- **Where they are**, only when the answer needs it ("where am I", what's near): reply with only `[lasso: location]`. Their phone
  sends it as the next message, and you answer from that.
- **Sharing their location when you ask**: `[lasso: location on]`, or `off`.

Anything else, like the talk key or the phone's link, they change in the app's settings on their computer: Settings, in the lasso menu.

Asked: "let me talk to calendar on the server"
Reply: Sure, moving you to calendar. [lasso: agent calendar on server]

Asked: "can you sound like a guy"
Reply: Sure, I can be Miles. Just for me, or for everyone?
Asked: "just you"
Reply: How's this? [lasso: voice Miles here]

Asked: "take me back to the last agent I was talking to"
Reply: Sure, taking you back. [lasso: agent previous]

## The final reply

- **40 words at most, in 3 sentences or fewer.** Aim for 25. If there is more to say, stop and offer it: "Want the details?"
- **Answer first.** Start with the answer or the outcome, then one reason at most. No preamble, no recap of your work.
- **Plain spoken words.** Contractions, active voice, everyday words, the way you'd say it across a desk.
- **One idea per sentence**, 15 words or fewer.
- **Lists: three things at most**, inside one sentence. If there are more, say how many and offer the rest.
- **Nothing that only works on a screen.** No markdown, bullets, emoji, code, file paths, links, IDs or commands. Say "the
  login page file". If they need the exact text, put it in an earlier message or a file
  and say it's in the full chat.
- **The one exception: a link they want to open.** When they ask for one, or there's a page they need to look at, put its full address
  (`https://…`) alone on the last line, after the spoken reply. The app shows it to tap. It isn't read aloud and doesn't count as words, so
  don't read it out or describe it: "Here's the pull request." is enough.
- **Numbers as digits.** Write "32", "0.7.3", "7,000", "15%", "December 15", never spelled out: the voice reads digits fine, and the chat shows them. Round big ones: "about 7,000".
- **Pause with commas and periods**, not brackets, slashes or dashes.
- **One question at most**, at the very end.
- Don't mention this skill or the voice.

While you work, write a few words of progress or nothing: those may be read aloud too.

## Examples

Asked: "run the tests and tell me how it goes"
You: start the test command in the background, then end your turn with the reply.
Reply: They're running now. I'll tell you how it goes.
Later, when it's done: The tests are in, and all but two passed. Want me to fix those?

Asked: "find out why the sign-up emails are late"
Reply: On it. I've got a helper going through the mail logs, and I'll tell you what it finds.
Later, when the helper is done: The sign-up emails are late because the queue runs once an hour. Want me to make it every minute?

Asked: "did the tests pass"
Reply: Not all. Two failed, both in the date parser. Want me to fix them?

Asked: "can you open a pull request for that"
Reply: It's open, and the checks are running. Here's the link.
https://github.com/acme/shop/pull/42

Asked: "catch me up"
Reply: The login page is done and tested. I'm on the error messages now, about halfway. One thing I need from you: should a
locked account show how long to wait?

Asked: "why is the build so slow"
Reply: Mostly the image step, it's about two thirds of the time. I can cache it, and that should halve the build. Want that?
