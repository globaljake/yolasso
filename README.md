# Yo Lasso

**Talk with the agents you already have running.**

Some work needs you at the computer, deep in a session. Some of it is a conversation: what did you find, what's left, try it
the other way. Yo Lasso gives you that conversation with the same sessions you run in [Rex](https://www.superlogical.com/rex) or
[Herdr](https://herdr.dev). Not a new chat, and not a copy: the agent that knows everything you've been working on.

- **You hear the short version.** Agents answer in a sentence or two, made for listening. Ask for more when you want it.
- **The details stay put.** Everything the agent did is in its session, ready to dive into from your phone or back at your desk.
- **Wherever you are.** Talk from your phone, out on a walk or pacing around the room, or hold a key at your Mac.

![Demo: you hold a key on the Mac and ask an agent to run the tests. The same conversation is on the phone, and the result shows up on both.](docs/start-on-mac-carry-on-from-phone.gif)

*Demo, with made-up agents: start on your Mac, carry on from your phone.*

It mirrors the Rex or Herdr on the computer you install it on, or both in one list. If they also have other machines, the agents
there are in the list too, with nothing to install on them.

Yo Lasso is new, and support for Rex is its newest part. Other computers in Rex work with their Tailscale address. With an `ssh://`
address as well, you hear answers a few seconds sooner. The Linux version has been tried on Ubuntu 24.04 (x64), not yet on ARM.

| | You get | You need |
|---|---|---|
| [On a Mac](#on-a-mac) | Hold a key and talk, plus the phone companion app | Apple silicon, macOS 15 or later, Rex or Herdr |
| [On a Linux server](#on-a-linux-server) | The phone companion app | 64-bit Linux with systemd and glibc 2.35 or later (Ubuntu 22.04, Debian 12), Rex or Herdr |

The phone companion app also needs [Tailscale](https://tailscale.com) on the computer and on your phone, signed in to the same account.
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

Want it quiet? On your phone, tap the speaker at the top: the same short answers, only not read out loud. On your Mac, turn off
conversation mode in **Settings… → General**: then you get full answers on screen. Or say so, and it changes where you said it.

Setup teaches your agents this with a small skill, `yolasso-converse`. You can also run it yourself, for the short version of where a
session stands: in Claude Code, type `/yolasso-converse`.

## Which agents

Any agent that runs in Rex or Herdr, with any model.

| Agent | What you get |
|---|---|
| Claude Code, Codex, OpenCode, Gemini CLI, Pi, Qwen Code | Its steps and replies, shown and read out loud |
| Any other agent that tells Rex or Herdr its status | It gets your words, and you hear when it's done or needs you. You read its answer in its terminal, also from your phone |

## On a Mac

1. Download **Yo-Lasso.zip** from the [latest release](https://github.com/globaljake/yolasso/releases/latest) and open it.
2. Drag **Yo Lasso** into your **Applications** folder, then open it.
3. macOS will say it can't check the app, because it isn't notarized by Apple yet. Click **Done**, go to
   **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**.
4. Follow the setup window. It downloads the speech model (731 MB), asks for the microphone and Accessibility, and lets you
   pick your talk key, a voice, an agent, and your phone. If Rex or Herdr knows other computers of yours, the last step asks which
   ones host the phone companion app, and puts it on them.

Then hold your key, talk, and let go. Everything else is in **Settings…**, in the lasso icon in your menu bar.

Or click the lasso in the bar to talk, and again to send. Click the agent's name to switch to another one, and the little speaker
after a reply to hear it again. To type instead, choose **Open convo** in the lasso menu.
The circle's color says what's going on: yellow is ready, red is listening, green is sending, blue is working, and purple is speaking.
Click a link to open it, and right-click a message to copy it. In an open conversation you can also select words and press ⌘C.

The bar shows the last thing you said and its answer, and goes away by itself. You can also swipe it away with two fingers, or click
the x that shows when your mouse is on it. Drag it from anywhere to move it, except from the words of an open conversation.

Click the conversation to open it and scroll through all of it. When nothing has happened for 15 seconds, it's small again and then
goes away as usual.

**Update:** quit Yo Lasso, then do steps 1 and 2 again, and step 3 if macOS asks. Your settings and your phone's link stay.

**Remove:**

1. If you use your phone with it, turn that off in **Settings… → Phone**. Then quit Yo Lasso and drag it to the Trash.
2. Delete the folders `~/Library/Application Support/Yo Lasso`, `~/.claude/skills/yolasso-converse` and
   `~/.agents/skills/yolasso-converse`.

### Your other computers

**Settings… → Phone** lists the computers your Rex and Herdr know, next to this Mac, and asks them how they are when you open it.
Host the phone companion app on as many as you like: on a Linux computer it serves around the clock, also while your Mac sleeps.
Pick one to get its code, switch its **Host the phone companion app here** on or off (its link stays the same), update it,
reset its link, or remove it. Setting one up asks first, then copies Yo Lasso over through the connection Rex or Herdr already has,
as your own user there, never with sudo. When something's in the way, it says what, with a command to copy or a page to open.

In the lasso menu, **Open on your phone** shows this Mac's code, and with others set up, each one's code in its own submenu.

## On a Linux server

Log in as the user your agents run as, then:

```sh
git clone https://github.com/globaljake/yolasso
cd yolasso
./install.sh
```

It downloads about 150 MB, starts the phone companion app, and shows a code to scan with your phone's camera. If Tailscale is missing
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

## On your phone

![Demo: you hold the button on the phone and say "Yes, fix both of them". The words and the answer show up on the phone and on the Mac.](docs/answer-from-phone.gif)

*Demo: answer from your phone, and your Mac keeps up.*

1. Install Tailscale and sign in to the same account as your computer.
2. Scan the code with the Camera app, and open the link in Safari or Chrome. On a Mac it's in the lasso menu, under **Open on your
   phone**.
3. Allow the microphone, and tap the agent's name to pick one. Tap the lasso to talk and again to send, or hold it and let go.
4. Got a word wrong? Tap your words while you talk, fix them, then send. Or type in the box. **Never mind** throws them away.
5. Hold your finger on any message to select and copy, or tap the small copy button after a reply. Links open in your browser.
6. The speaker at the top turns **talk back** on and off: whether replies are read out loud. They're short either way. For everything
   the agent does, tap the sliders at the top, then **Open the session**.

To keep it handy, use **Share → Add to Home Screen**.

**Several computers.** Each one hosting the phone companion app has its own code. Once you've opened your Mac's, the sliders at
the top end with **Served from**: every computer that hosts it, with a check on the one you're on. Tap another to go there. If it's
asleep or off, you stay where you are and it says so. In **Your herd**, tap **Served from …** to get there.

## Voices

Every agent speaks in the voice you picked in setup, new ones too, until you give it one of its own. It keeps that when the app or the
computer restarts, and when you resume its chat in another pane.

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
- Replies are read out by a voice that runs on your computer.
- Your phone reaches the computer through Tailscale, which only your own devices can use. The link in the code also holds a
  secret key. Anyone with both could talk to every agent in that computer's Rex or Herdr, their other machines included, so don't share it.
- Where the keys are. Each computer has its own: on a Mac in `~/Library/Application Support/Yo Lasso/phone.key`, on Linux in
  `~/.config/yolasso/phone.key`, readable only by you. Your phone keeps each one in that computer's own page (its browser storage
  for that address), and takes the key out of the address as soon as the page opens. A page never holds another computer's key.
- To go between computers, the pages pass each other only names and addresses. The first time you go to one, your Mac's page
  hands your phone its link, once: your Mac asks that computer for it over Rex or Herdr and keeps it in memory, never on disk.
  Going to a computer that hasn't been opened from your Mac yet asks you to do that once.
- **Reset the link** in Settings → Phone makes a new key for one computer; **Reset every link** does it for all of them, this Mac
  first. Every phone with an old link is signed out of that computer.

Yo Lasso is an independent project, not made by or connected with Rex, Herdr or Anthropic. It's open source under the
[MIT license](LICENSE). What it's made with has [its own](Resources/THIRD-PARTY.txt).

## How it's put together

- `Sources/YoLasso`: the app (start at `main.swift`).
- `Resources`: the bar (`bar.html`), the setup window (`setup.html`) and Settings (`settings.html`). Those two share `look.css` and
  `look.js`.
- `helpers`: scripts that both versions run with their own copy of Node. `agents.mjs` finds the agents, `chats.mjs` knows where each
  kind keeps its chat (add a new kind there), `bridge.mjs` sends your words and
  follows the reply, `server.mjs` and `phone.html` are the phone companion app. `terminals.mjs` is all they
  know about where agents run: `herdr.mjs` uses Herdr's `hc` command and `rex.mjs` uses Rex's `rex`. The agents' files are only read.
- `helpers/voices.mjs` knows who speaks in which voice (and `catalog.json` the voices there are), `history.mjs` who you talked to.
- `helpers/voice.mjs` reads replies aloud with [Phonon](https://huggingface.co/gradium/phonon-31m-en), and `helpers/skill` is the
  small skill for conversation mode. Claude Code is sent `/yolasso-converse` with your words; other agents can use the skill too, and get a short
  note with your words, which works in all of them.
- `helpers/computers.mjs`: your other computers, for Settings and the menu: what Rex and Herdr know, how each is, and putting the
  phone companion app on them. `server/page.mjs` is what it does there, and what `yolasso` does too.
- `install.sh` and `server`: the Linux version and its `yolasso` command. `fetch.sh` downloads Node and the voice for both.
- On your Mac: the speech model and the phone's secret key in `~/Library/Application Support/Yo Lasso`, a log without your
  words in `~/Library/Logs/YoLasso.log`.

## Build the Mac app

`./build.sh` makes `build/Yo Lasso.app`; `./build.sh install` also puts it in `~/Applications` and starts it. Needs Xcode.
With a Developer ID Application certificate it signs for anyone's Mac (hardened runtime, entitlements in `Signing/`), and
`./build.sh --notarize` also has Apple notarize it, staples the ticket, and makes `build/Yo-Lasso.zip` for a release. That needs a
notarytool keychain profile named `yolasso` (`xcrun notarytool store-credentials yolasso`).

Checks that ask for nothing and send nothing: `build/Yo Lasso.app/Contents/MacOS/YoLasso --demo some-16khz.wav out-folder`
(the bar) and `--setup-demo out-folder` (every setup screen). The ones in `checks` each say how to run them at the top.
