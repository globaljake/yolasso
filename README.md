# Yo Lasso

**Talk with the agents you already have running.**

Some work needs you at the computer, deep in a session. Some of it is a conversation: what did you find, what's left, try it
the other way. Yo Lasso gives you that conversation with the same sessions you run in [Herdr](https://herdr.dev) or
[Rex](https://www.superlogical.com/rex). Not a new chat, and not a copy: the agent that knows everything you've been working on.

- **You hear the short version.** Agents answer in a sentence or two, made for listening. Ask for more when you want it.
- **The details stay put.** Everything the agent did is in its session, ready to dive into from your phone or back at your desk.
- **Wherever you are.** Talk from your phone, out on a walk or pacing around the room, or hold a key at your Mac.

![Demo: you hold a key on the Mac and ask an agent to run the tests. The same conversation is on the phone, and the result shows up on both.](docs/start-on-mac-carry-on-from-phone.gif)

*Demo, with made-up agents: start on your Mac, carry on from your phone.*

It mirrors the Herdr or Rex on the computer you install it on, or both in one list. If they also have other machines, the agents
there are in the list too, with nothing to install on them.

Yo Lasso is new, and support for Rex is its newest part. Other computers in Rex work with their Tailscale address. With an `ssh://`
address as well, you hear answers a few seconds sooner. The Linux version has been tried on Ubuntu 24.04 (x64), not yet on ARM.

| | You get | You need |
|---|---|---|
| [On a Mac](#on-a-mac) | Hold a key and talk, plus the phone page | Apple silicon, macOS 15 or later, Herdr or Rex |
| [On a Linux server](#on-a-linux-server) | The phone page | 64-bit Linux with systemd and glibc 2.35 or later (Ubuntu 22.04, Debian 12), Herdr or Rex |

The phone page also needs [Tailscale](https://tailscale.com) on the computer and on your phone, signed in to the same account.
It's free for personal use, and setup walks you through it.

## Conversation mode

This is how Yo Lasso works: you talk, and hear an answer of a sentence or two. The details stay in the session. Say "catch me
up" for what's done, what's happening and what the agent needs from you. You can also ask the agent to change the
app: "switch to the calendar agent", "sound like a guy", "turn conversation mode off".

It knows your other agents too. Ask "which agents do I have", "who needs me", or say "switch me to the latest one" or "take me to
whoever needs me". You're moved right away, and then hear that agent's name and its last message. An agent that asks gets the names,
places and status of your agents, never what's in their chats.

![Demo: you say "Switch me to calendar" on the Mac. The Mac and the phone both move to the calendar agent, and you hear its last message.](docs/switch-agents-by-voice.gif)

*Demo: switch agents by voice.*

You don't have to wait for long jobs. An agent that can start helpers, like Claude Code, hands the job to one and answers right away,
so you can keep talking. When the helper is done, you hear what came of it, on the phone or computer you last talked from. On the
phone, the page has to be open.

Want it quiet? Turn conversation mode off: at the top of the phone page, in **Settings… → General** on your Mac, or by saying so.
Then it's a plain chat with the same session: full answers on screen, and your phone shows everything the agent does, live. Turn it
back on and you see only your conversation: each thing you said in conversation mode, and its answer.

Setup teaches your agents this with a small skill, `yolasso-converse`. You can also run it yourself, for the short version of where a
session stands: in Claude Code, type `/yolasso-converse`.

## Which agents

Any agent that runs in Herdr or Rex, with any model.

| Agent | What you get |
|---|---|
| Claude Code, Codex, OpenCode, Gemini CLI, Pi, Qwen Code | Its steps and replies, shown and read out loud |
| Any other agent that tells Herdr or Rex its status | It gets your words, and you hear when it's done or needs you. You read its answer in its terminal, also from your phone |

## On a Mac

1. Download **Yo-Lasso.zip** from the [latest release](https://github.com/globaljake/yolasso/releases/latest) and open it.
2. Drag **Yo Lasso** into your **Applications** folder, then open it.
3. macOS will say it can't check the app, because it isn't notarized by Apple yet. Click **Done**, go to
   **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**.
4. Follow the setup window. It downloads the speech model (731 MB), asks for the microphone and Accessibility, and lets you
   pick your talk key, a voice, an agent, and your phone.

Then hold your key, talk, and let go. Everything else is in **Settings…**, in the lasso icon in your menu bar.

Or click the lasso in the bar to talk, and again to send. Click the agent's name to switch to another one, and the little speaker
after a reply to hear it again. To type instead, choose **Open convo** in the lasso menu.

The bar shows the last thing you said and its answer, and goes away by itself. You can also swipe it away with two fingers, or click
the x that shows when your mouse is on it. Drag it from anywhere to move it.

Click the conversation to open it and scroll through all of it. When nothing has happened for 15 seconds, it's small again and then
goes away as usual.

**Update:** quit Yo Lasso, then do steps 1 and 2 again, and step 3 if macOS asks. Your settings and your phone's link stay.

**Remove:**

1. If you use your phone with it, turn that off in **Settings… → Phone**. Then quit Yo Lasso and drag it to the Trash.
2. Delete the folders `~/Library/Application Support/Yo Lasso`, `~/.claude/skills/yolasso-converse` and
   `~/.agents/skills/yolasso-converse`.

## On a Linux server

Log in as the user your agents run as, then:

```sh
git clone https://github.com/globaljake/yolasso
cd yolasso
./install.sh
```

It downloads about 150 MB, starts the phone page, and shows a code to scan with your phone's camera. If Tailscale is missing
or signed out, it tells you what to run. Everything stays in your home folder, and it starts again by itself after a restart.

| Command | What it does |
|---|---|
| `yolasso qr` | Show the code again |
| `yolasso status` | See what's running |
| `yolasso voice Juniper` | Change the default voice (`yolasso voice` lists them) |
| `yolasso reset` | Make a new code and sign out every phone |
| `yolasso uninstall` | Remove it all |

If the command isn't found, use `~/.local/bin/yolasso`.

**Update:** in the `yolasso` folder, run `git pull && ./install.sh`.

## On your phone

![Demo: you hold the button on the phone and say "Yes, fix both of them". The words and the answer show up on the phone and on the Mac.](docs/answer-from-phone.gif)

*Demo: answer from your phone, and your Mac keeps up.*

1. Install Tailscale and sign in to the same account as your computer.
2. Scan the code with the Camera app, and open the link in Safari or Chrome. On a Mac it's in the lasso menu, under **Open on your
   phone**.
3. Allow the microphone, pick an agent, and hold the button to talk, or tap it to start and stop.
4. Got a word wrong? Tap **Edit** while you talk, or tap the words, and fix them before you send. With conversation mode off, your
   words always go into the box first.

To keep it handy, use **Share → Add to Home Screen**. If you install it on several computers, each has its own code and its own icon.

## Voices

Every agent speaks in the voice you picked in setup, new ones too, until you give it one of its own. It keeps that when the app or the
computer restarts, and when you resume its chat in another pane.

- **On a Mac:** **Settings… → Voices**, in the lasso menu. Tap one to hear it, then make it the default if you like it. Choose who sounds
  like what, and add from 34 more.
- **On your phone:** tap the agent's name, then **Voice**.
- **By voice:** "use Miles for this one", "use Miles for everyone", "give calendar Zoey", "go back to the default voice". If you don't say
  whose, the agent asks.

You can also say "go back" to return to the agent you talked to before, and ask "who was I talking to earlier?". For that, the app keeps
a list of the last 50 visits on your computer: which agent and when, never what you said.

## What goes where

- **On a Mac,** your voice is turned into text on the Mac. The audio never leaves it.
- **On your phone,** your phone's browser turns your voice into text, and may send the audio to Apple or Google for that.
- Replies are read out by a voice that runs on your computer.
- Your phone reaches the computer through Tailscale, which only your own devices can use. The link in the code also holds a
  secret key. Anyone with both could talk to every agent in that computer's Herdr or Rex, their other machines included, so don't share it.

Yo Lasso is an independent project, not made by or connected with Herdr, Rex or Anthropic. It's open source under the
[MIT license](LICENSE). What it's made with has [its own](Resources/THIRD-PARTY.txt).

## How it's put together

- `Sources/YoLasso`: the app (start at `main.swift`).
- `Resources`: the bar (`bar.html`), the setup window (`setup.html`) and Settings (`settings.html`). Those two share `look.css` and
  `look.js`.
- `helpers`: scripts that both versions run with their own copy of Node. `agents.mjs` finds the agents, `chats.mjs` knows where each
  kind keeps its chat (add a new kind there), `bridge.mjs` sends your words and
  follows the reply, `server.mjs` and `phone.html` are the phone page. `terminals.mjs` is all they
  know about where agents run: `herdr.mjs` uses Herdr's `hc` command and `rex.mjs` uses Rex's `rex`. The agents' files are only read.
- `helpers/voices.mjs` knows who speaks in which voice (and `catalog.json` the voices there are), `history.mjs` who you talked to.
- `helpers/voice.mjs` reads replies aloud with [Phonon](https://huggingface.co/gradium/phonon-31m-en), and `helpers/skill` is the
  small skill for conversation mode. Claude Code is sent `/yolasso-converse` with your words; other agents can use the skill too, and get a short
  note with your words, which works in all of them.
- `install.sh` and `server`: the Linux version and its `yolasso` command. `fetch.sh` downloads Node and the voice for both.
- On your Mac: the speech model and the phone's secret key in `~/Library/Application Support/Yo Lasso`, a log without your
  words in `~/Library/Logs/YoLasso.log`.

## Build the Mac app

`./build.sh` makes `build/Yo Lasso.app`; `./build.sh install` also puts it in `~/Applications` and starts it. Needs Xcode.

Checks that ask for nothing and send nothing: `build/Yo Lasso.app/Contents/MacOS/YoLasso --demo some-16khz.wav out-folder`
(the bar) and `--setup-demo out-folder` (every setup screen). The ones in `checks` each say how to run them at the top.
