# Yo Lasso guide

New here? Start with the [front page](../README.md).

[How talking works](#how-talking-works) · [On a Mac](#on-a-mac) · [On your phone](#on-your-phone) · [On a Linux server](#on-a-linux-server) · [Voices](#voices) · [What goes where](#what-goes-where)

Yo Lasso is new, and support for Rex is its newest part. Other computers in Rex work with their Tailscale address. With an `ssh://`
address as well, you hear answers a few seconds sooner. The Linux version has been tried on Ubuntu 24.04 (x64), not yet on ARM.

## How talking works

You talk, and hear an answer of a sentence or two. The details stay in the session. Say "catch me
up" for what's done, what's happening and what the agent needs from you. You can also ask the agent to change the
app: "switch to the calendar agent", "sound like a guy", "turn talk back off".

It knows your other agents too. Ask "which agents do I have", "who needs me", or say "switch me to the latest one" or "take me to
whoever needs me". You're moved right away, and then hear that agent's name and its last message. An agent that asks gets the names,
places and status of your agents, never what's in their sessions, except
that an agent without a name goes by its chat's title.

![Demo: you say "Switch me to calendar" on the Mac. The Mac and the phone both move to the calendar agent, and you hear its last message.](switch-agents-by-voice.gif)

*Demo: switch agents by voice.*

You don't have to wait for long jobs. An agent that can start helpers, like Claude Code, hands the job to one and answers right away,
so you can keep talking. When the helper is done, you hear what came of it, on the phone or computer you last talked from. On the
phone, the page has to be open.

Want it quiet? Turn off **Talk back**: the same short answers, only not read out loud. Tap the speaker at the top on your phone, or
click the one in the bar on your Mac. It's also in the lasso menu and in **Settings… → Talking**. Each device has its own switch. Or say
so, and it changes where you said it.

Setup teaches your agents this with a small skill, `yolasso-converse`. You can also run it yourself, for the short version of where a
session stands: in Claude Code, type `/yolasso-converse`.

## On a Mac

1. Download **Yo-Lasso.zip** from the [latest release](https://github.com/globaljake/yolasso/releases/latest) and open it.
2. Drag **Yo Lasso** into your **Applications** folder, then open it.
3. Follow the setup window. It downloads the speech model (731 MB), asks for the microphone and Accessibility, and lets you
   pick your talk key, a voice, an agent, and your phone. If Rex or Herdr knows other computers of yours, the phone step asks which
   ones host the phone companion app, and puts it on them. Last, you try your key.

Then hold your key, talk, and let go. Everything else is in **Settings…**, in the lasso icon in your menu bar.

Your talk key does three things:

- **Hold** it to talk. Letting go sends.
- **Tap it twice** to talk hands-free. The bar says **Hands-free** and shows how loud you are. Tap the key once more to send, or
  press Esc to drop what you said.
- **Tap it once** to type. The bar opens with the cursor in it and the agent's last messages below, and the app you were in stays
  in front. Enter sends. Type `/` for the agent's skills and commands, and `@` to switch to another agent. When the agent needs
  you, answer with 1–9, or the arrows and Enter, or type your answer. Esc, another tap, or a click somewhere else closes it.

Or click the lasso in the bar to talk, and again to send. Click the agent's name to switch to another one, and the little speaker
after a reply to hear it again. You can also choose **Open convo** in the lasso menu to type.
The circle's color says what's going on: yellow is ready, red is listening, green is sending, blue is working, and purple is speaking.
Click a link to open it, and right-click a message to copy it. In an open conversation you can also select words and press ⌘C.

The bar isn't on your screen until you use it: the lasso icon in the menu bar shows how things are. When it comes up, it's always the
same size at the top of your screen, like Spotlight, and only grows downward. It shows the last thing you said and its answer, and
goes away by itself after a few seconds; it stays while your mouse is on it. You can also swipe it away with two fingers, or click
the x that shows when your mouse is on it. Drag it from anywhere to move it, except from the words of an open conversation, and it
comes up there from then on.

It also comes up by itself when your agent says something on its own, and when it needs you: click an answer, tap your key to type
one, or press Esc to put it away. A question stays until it's answered or you press Esc.

If you've typed to the agent straight in its terminal since you last talked through Yo Lasso, the bar says how many messages
there were, with Claude Code's recap when there is one. Click **Catch me up**, or press ⌘↵ while you're typing, and it tells you
what went on. Questions you answered show as a line too ("You answered …").

Click the conversation to open it and scroll through all of it. When nothing has happened for 15 seconds, it's small again and then
goes away as usual.

**Orb style:** in **Settings… → General → Display → Style**, choose **Orb** instead of **Spotlight bar**. The change takes effect
straight away. The key, the gestures and the messages are the same; only where they show changes:

- A small dot sits at the bottom right of your screen. It is bigger and blue while your agent works, and bigger and yellow when it
  needs you. Click it to type, as with a tap of your key.
- While you talk, the edges of your screen darken a little, like a soft vignette. They get a little darker as you talk, and the dot
  swells a little. Hands-free, the dot has a lock on it and the edges are a little darker, with the darkness moving slowly around
  them. Clicks go through it. With **Reduce motion** turned on in macOS, it stays still.
- Replies, questions and the chat you type in open in a card that grows out of the dot. The line you type in is at the bottom of the card. A
  reply goes away after a few seconds unless your mouse is on it. A question stays until it's answered or you press Esc.
- The card stays by the dot: you can't drag it.

**Update:** **Settings… → About** says when there's a new version, and **Update and restart** puts it in. It looks once a day, which
you can turn off there. From 0.6 or older, quit Yo Lasso and do steps 1 and 2 again, and step 3 if macOS asks. Either way your
settings and your phone's link stay.

**Can't find it?** Open Yo Lasso again: that puts its icon back and opens Settings, which has a **Restart** button. With many icons in
your menu bar, macOS may hide it.

**Remove:**

1. If you use your phone with it, turn that off in **Settings… → Phone**. Then quit Yo Lasso and drag it to the Trash.
2. Delete the folders `~/Library/Application Support/Yo Lasso`, `~/.claude/skills/yolasso-converse`,
   `~/.claude/skills/start-yolasso-converse` and `~/.agents/skills/yolasso-converse`.

### Your other computers

**Settings… → Phone** lists the computers your Rex and/or Herdr know, next to this Mac, and asks them how they are when you open it.
Host the phone companion app on any of your computers, as many as you like.
Pick one to get its code, switch its **Host the phone companion app here** on or off (its link stays the same), update it,
reset its link, or remove it. Setting one up asks first, then copies Yo Lasso over through the connection Rex or Herdr already has,
as your own user there, never with sudo. That can be a Linux computer, or another Apple silicon Mac that doesn't run the Yo Lasso app
itself: there it's only the page and the voice, with no microphone, and launchd keeps it running. If this Mac reaches it over ssh, turn
on Remote Login there (**System Settings → General → Sharing**). When something's in the way, it says what, with a command to copy or a page to open.

In the lasso menu, **Open on your phone** shows this Mac's code, and with others set up, each one's code in its own submenu.

## On your phone

![Demo: you hold the button on the phone and say "Yes, fix both of them". The words and the answer show up on the phone and on the Mac.](answer-from-phone.gif)

*Demo: answer from your phone, and your Mac keeps up.*

1. Install Tailscale and sign in to the same account as your computer. For the app, get [Yo Lasso for iPhone](https://apps.apple.com/app/id6849991523) too; or use your
   phone's browser.
2. Scan the code with the Camera app and tap the link. With the iPhone app it opens there, and without it, in your browser. On a Mac
   the code is in the lasso menu, under **Open on your phone**.
3. Allow the microphone, and tap the agent's name to pick one. Tap the lasso to talk and again to send, or hold it and let go.
4. Got a word wrong? Tap your words while you talk, fix them, then send. Or type in the box. **Never mind** throws them away.
5. Hold your finger on any message to select and copy, or tap the small copy button after a reply. Links open in your browser.
6. The speaker at the top turns **talk back** on and off: whether replies are read out loud. They're short either way. For everything
   the agent does, tap the sliders at the top, then **Open the session**: its real terminal, live, in its colours and with its
   scrollback. It's only to look at and copy from. Pinch to make it bigger.

7. When an agent asks you something or wants a permission, a card shows it right away. Answer in a tap.
8. Type `/` in the box for commands and skills: `/compact`, `/clear`, or one of the agent's own skills. You can also stop an agent.
9. React to a message with any emoji from your keyboard, as in Messages. Times show in the chat; swipe left for each message's.

**Notifications** (iPhone app): turn them on in the phone's Settings. As in Messages, you hear about every message an agent sends
you in Yo Lasso (its answer to what you said, or what it tells you later on its own), and when an agent needs you. Both are on
to start; each has its own switch. No notification comes for the conversation you have open in front of you; another agent's message shows as a banner at the top. Work that never becomes a message (a turn typed in its terminal) sends nothing. The check screen there shows the iPhone permission and sends a test.

In the browser, keep it handy with **Share → Add to Home Screen**.

**Several computers.** Each one hosting the phone companion app has its own code. Once you've opened your Mac's, the sliders at
the top end with **Served from**: every computer that hosts it, with a check on the one you're on. Tap another to go there. If it's
asleep or off, you stay where you are and it says so. In **Open agents**, tap **Served from …** to get there.

## On a Linux server

You need systemd, glibc 2.35 or later (Ubuntu 22.04, Debian 12) and, on Intel or AMD, a processor with AVX2.

Log in as the user your agents run as, then:

```sh
git clone https://github.com/globaljake/yolasso
cd yolasso
./install.sh
```

It downloads about 110 MB, starts the phone companion app, and shows a code to scan with your phone's camera. If Tailscale is missing
or signed out, it tells you what to run. Everything stays in your home folder, and it starts again by itself after a restart.

| Command | What it does |
|---|---|
| `yolasso qr` | Show the code again |
| `yolasso status` | See what's running |
| `yolasso on`, `yolasso off` | Start or stop the phone companion app. The link stays the same |
| `yolasso voice Juniper` | Change the default voice (`yolasso voice` lists them) |
| `yolasso reset` | Make a new code and sign out every phone |
| `yolasso uninstall` | Remove it all |

If the command isn't found, use `~/.local/bin/yolasso`.

**Update:** in the `yolasso` folder, run `git pull && ./install.sh`. Or from your Mac: **Settings… → Phone** says when one is older.

You don't need to log in there at all: your Mac can do all of this for you, in **Settings… → Phone**.

## Voices

Every agent speaks in the voice you picked in setup, new ones too, until you give it one of its own. It keeps that when the app or the
computer restarts, and when you resume its session in another pane.

- **On a Mac:** **Settings… → Voices**, in the lasso menu. Tap one to hear it, then make it the default if you like it. Choose who sounds
  like what, and add from 34 more.
- **On your phone:** tap the sliders at the top, then **Voice**.
- **By voice:** "use Miles for this one", "use Miles for everyone", "give calendar Zoey", "go back to the default voice". If you don't say
  whose, the agent asks.

You can also say "go back" to return to the agent you talked to before, and ask "who was I talking to earlier?". For that, the app keeps
a list of the last 50 visits on your computer: which agent and when, never what you said.

## What goes where

- **On a Mac,** your voice is turned into text on the Mac. The audio never leaves it.
- **On your phone,** your phone's browser turns your voice into text, and may send the audio to Apple or Google for that.
- Your words go to the agent you're talking to, such as Claude Code. Its maker's privacy policy covers what it does with them.
- Replies are read out by a voice that runs on your computer.
- **Notifications,** if you turn them on, go from your computer through a small relay of ours to Apple's push service and your
  iPhone. They hold the agent's name, the computer's name and, unless you turn off "The question itself", the start of its
  question (about 300 characters) with up to four of its answers to tap, or reply (about 150). The relay passes those words on without storing or logging them. It keeps
  your phone's push token, its push environment and a hash of its key, and forgets the phone when you turn notifications off. How it works: [`relay/`](../relay/README.md).
- The speech model, the voices and, on Linux, the programs it needs are downloaded from Hugging Face, GitHub and nodejs.org.
- Your phone reaches the computer through Tailscale, which only your own devices can use. The link in the code also holds a
  secret key. Anyone with both could talk to every agent in that computer's Rex or Herdr, their other machines included, so don't share it.
- Where the keys are. Each computer has its own: on a Mac in `~/Library/Application Support/Yo Lasso/phone.key`, on one that only hosts in
  `~/.config/yolasso/phone.key`, readable only by you. Your phone keeps each one in that computer's own page (its browser storage
  for that address), and takes the key out of the address as soon as the page opens. A page never holds another computer's key.
- To go between computers, the pages pass each other only names and addresses. The first time you go to one, your Mac's page
  hands your phone its link, once: your Mac asks that computer for it over Rex or Herdr and keeps it in memory, never on disk.
  Going to a computer that hasn't been opened from your Mac yet asks you to do that once.
- **Reset the link** in Settings → Phone makes a new key for one computer; **Reset every link** does it for all of them, this Mac
  first. Every phone with an old link is signed out of that computer.
