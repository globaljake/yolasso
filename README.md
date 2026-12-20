# Herd Lasso

**Talk with the agents you already have running.**

Some work needs you at the computer, deep in a session. Some of it is a conversation: what did you find, what's left, try it
the other way. Herd Lasso gives you that conversation with the same sessions you run in [Herdr](https://herdr.dev). Not a new
chat, and not a copy: the agent that knows everything you've been working on.

- **You hear the short version.** Agents answer in a sentence or two, made for listening. Ask for more when you want it.
- **The details stay put.** Everything the agent did is in its session, ready to dive into from your phone or back at your desk.
- **Wherever you are.** Talk from your phone, out on a walk or pacing around the room, or hold a key at your Mac.

It mirrors the Herdr on the computer you install it on. If that Herdr also has other machines, their agents are in the list too,
with nothing to install on them.

| | You get | You need |
|---|---|---|
| [On a Mac](#on-a-mac) | Hold a key and talk, plus the phone page | Apple silicon, macOS 14 or later, Herdr |
| [On a Linux server](#on-a-linux-server) | The phone page | 64-bit Linux with systemd, Herdr |

The phone page also needs [Tailscale](https://tailscale.com) on the computer and on your phone, signed in to the same account.
It's free for personal use, and setup walks you through it.

## Conversation mode

This is how Herd Lasso works: you talk, and hear an answer of a sentence or two. The details stay in the session. Say "catch me
up" for what's done, what's happening and what the agent needs from you.

Want it quiet? Turn conversation mode off, at the top of the phone page or in the lasso menu on your Mac. Then it's a plain chat
with the same session: full answers on screen. Your phone then shows the whole session live, with everything the agent does. Turn
it back on and you see only your conversation: each thing you said in conversation mode, and its answer.

Setup teaches your agents this with a small skill, `lasso-converse`. You can also run it yourself, for the short version of where a
session stands: in Claude Code, type `/lasso-converse`.

## Which agents

Any agent that runs in Herdr, with any model.

| Agent | What you get |
|---|---|
| Claude Code, Codex, OpenCode, Gemini CLI, Pi, Qwen Code | Its steps and replies, shown and read out loud |
| Any other agent that tells Herdr its status | It gets your words, and you hear when it's done or needs you. You read its answer in its terminal, also from your phone |

## On a Mac

1. Download **Herd-Lasso.zip** from the [latest release](https://github.com/globaljake/herdlasso/releases/latest) and open it.
2. Drag **Herd Lasso** into your **Applications** folder, then open it.
3. macOS will say it can't check the app, because it isn't registered with Apple yet. Click **Done**, go to
   **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**. You only do this once.
4. Follow the setup window. It downloads the speech model (731 MB), asks for the microphone and Accessibility, and lets you
   pick your talk key, a voice, an agent, and your phone.

Then hold your key, talk, and let go. Everything else is in the lasso icon in your menu bar.

**Update:** quit Herd Lasso, then do steps 1 and 2 again. Your settings stay.

**Remove:**

1. If you use your phone with it, turn that off in the lasso menu. Then quit Herd Lasso and drag it to the Trash.
2. Delete the folders `~/Library/Application Support/Herd Lasso`, `~/.claude/skills/lasso-converse` and
   `~/.agents/skills/lasso-converse`.

## On a Linux server

Log in as the user your agents run as, then:

```sh
git clone https://github.com/globaljake/herdlasso
cd herdlasso
./install.sh
```

It downloads about 150 MB, starts the phone page, and shows a code to scan with your phone's camera. If Tailscale is missing
or signed out, it tells you what to run. Everything stays in your home folder, and it starts again by itself after a restart.

| Command | What it does |
|---|---|
| `herdlasso qr` | Show the code again |
| `herdlasso status` | See what's running |
| `herdlasso voice Juniper` | Change the voice (`herdlasso voice` lists them) |
| `herdlasso reset` | Make a new code and sign out every phone |
| `herdlasso uninstall` | Remove it all |

If the command isn't found, use `~/.local/bin/herdlasso`.

**Update:** in the `herdlasso` folder, run `git pull && ./install.sh`.

## On your phone

1. Install Tailscale and sign in to the same account as your computer.
2. Scan the code with the Camera app, and open the link in Safari or Chrome.
3. Allow the microphone, pick an agent, and hold the button to talk, or tap it to start and stop.
4. Got a word wrong? Tap **Edit** while you talk, or tap the words, and fix them before you send. With conversation mode off, your
   words always go into the box first.

To keep it handy, use **Share → Add to Home Screen**. If you install it on several computers, each has its own code and its own icon.

## What goes where

- **On a Mac,** your voice is turned into text on the Mac. The audio never leaves it.
- **On your phone,** your phone's browser turns your voice into text, and may send the audio to Apple or Google for that.
- Replies are read out by a voice that runs on your computer.
- Your phone reaches the computer through Tailscale, which only your own devices can use. The link in the code also holds a
  secret key. Anyone with both could talk to every agent in that computer's Herdr, its other machines included, so don't share it.

Herd Lasso is an independent project, not made by or connected with Herdr or Anthropic.

## How it's put together

- `Sources/HerdLasso`: the app (start at `main.swift`).
- `Resources`: the bar (`bar.html`) and the setup window (`setup.html`).
- `helpers`: scripts that both versions run with their own copy of Node. `agents.mjs` finds the agents, `chats.mjs` knows where each
  kind keeps its chat (add a new kind there), `bridge.mjs` sends your words and
  follows the reply, `server.mjs` and `phone.html` are the phone page. They use Herdr's `hc` command, and only read the agents' files.
- `helpers/voice.mjs` reads replies aloud with [Phonon](https://huggingface.co/gradium/phonon-31m-en), and `helpers/skill` is the
  small skill for conversation mode. Claude Code is sent `/lasso-converse` with your words; other agents can use the skill too, and get a short
  note with your words, which works in all of them.
- `install.sh` and `server`: the Linux version and its `herdlasso` command. `fetch.sh` downloads Node and the voice for both.
- On your Mac: the speech model and the phone's secret key in `~/Library/Application Support/Herd Lasso`, a log without your
  words in `~/Library/Logs/HerdLasso.log`.

## Build the Mac app

`./build.sh` makes `build/Herd Lasso.app`; `./build.sh install` also puts it in `~/Applications` and starts it. Needs Xcode.

Checks that ask for nothing and send nothing: `build/Herd Lasso.app/Contents/MacOS/HerdLasso --demo some-16khz.wav out-folder`
(the bar) and `--setup-demo out-folder` (every setup screen).
