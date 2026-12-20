# Herd Lasso

Talk to your Claude Code agents in [Herdr](https://herdr.dev), from your Mac or your phone. Say what you want, and the
agent's steps and reply show on screen and are read out loud.

Install it on each computer your agents run on. It talks only to the agents on that computer.

| | You get | You need |
|---|---|---|
| [On a Mac](#on-a-mac) | Hold a key and talk, plus the phone page | Apple silicon, macOS 14 or later, Herdr |
| [On a Linux server](#on-a-linux-server) | The phone page | 64-bit Linux with systemd, Herdr |

The phone page also needs [Tailscale](https://tailscale.com) on the computer and on your phone, signed in to the same account.
It's free for personal use, and setup walks you through it.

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

1. In the lasso menu, turn off **Voice → Teach agents to talk back** and **turn off the phone page**, if you use them.
2. Quit Herd Lasso and drag it to the Trash.
3. Delete the folder `~/Library/Application Support/Herd Lasso`.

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
| `herdlasso skill on` | Teach your agents to give short answers that sound natural |
| `herdlasso reset` | Make a new code and sign out every phone |
| `herdlasso uninstall` | Remove it all |

If the command isn't found, use `~/.local/bin/herdlasso`.

**Update:** in the `herdlasso` folder, run `git pull && ./install.sh`.

## On your phone

1. Install Tailscale and sign in to the same account as your computer.
2. Scan the code with the Camera app, and open the link in Safari or Chrome.
3. Allow the microphone, pick an agent, and hold the button to talk.

To keep it handy, use **Share → Add to Home Screen**. With several computers, each has its own code and its own icon.

## What goes where

- **On a Mac,** your voice is turned into text on the Mac. The audio never leaves it.
- **On your phone,** your phone's browser turns your voice into text, and may send the audio to Apple or Google for that.
- Replies are read out by a voice that runs on your computer.
- Your phone reaches the computer through Tailscale, which only your own devices can use. The link in the code also holds a
  secret key. Anyone with both could talk to your agents, so don't share it.

Herd Lasso is an independent project, not made by or connected with Herdr or Anthropic.

## How it's put together

- `Sources/HerdLasso`: the app (start at `main.swift`).
- `Resources`: the bar (`bar.html`) and the setup window (`setup.html`).
- `helpers`: scripts that both versions run with their own copy of Node. `agents.mjs` finds the agents, `bridge.mjs` sends your words and
  follows the reply, `server.mjs` and `phone.html` are the phone page. They use Herdr's `hc` command and read Claude
  Code's own transcript files.
- `helpers/voice.mjs` reads replies aloud with [Phonon](https://huggingface.co/gradium/phonon-31m-en), and `helpers/skill` is the
  small skill that teaches agents to answer in words that sound good. It goes into `~/.claude/skills/lasso` only if you turn it on.
- `install.sh` and `server`: the Linux version and its `herdlasso` command. `fetch.sh` downloads Node and the voice for both.
- On your Mac: the speech model and the phone's secret key in `~/Library/Application Support/Herd Lasso`, a log without your
  words in `~/Library/Logs/HerdLasso.log`.

## Build the Mac app

`./build.sh` makes `build/Herd Lasso.app`; `./build.sh install` also puts it in `~/Applications` and starts it. Needs Xcode.

Checks that ask for nothing and send nothing: `build/Herd Lasso.app/Contents/MacOS/HerdLasso --demo some-16khz.wav out-folder`
(the bar) and `--setup-demo out-folder` (every setup screen).
