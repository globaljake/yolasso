# Herd Lasso

Talk to your Claude Code agents in [Herdr](https://herdr.dev). Hold a key, say what you want, let go. The agent's steps
and reply show in a small floating bar, and can be read aloud.

One Mac app with everything inside. Your voice is turned into text on your Mac; the audio never leaves it. Herd Lasso talks to
the agents on the Mac it's installed on. To use it on another Mac, install it there too.

Needs an Apple silicon Mac with macOS 14 or later, and Herdr. Herd Lasso is an independent project, not made by or connected
with Herdr or Anthropic.

## How it's put together

- `Sources/HerdLasso`: the app (start at `main.swift`).
- `Resources`: the bar (`bar.html`) and the setup window (`setup.html`).
- `helpers`: scripts the app runs with the Node inside it. `agents.mjs` finds the agents, `bridge.mjs` sends your words and
  follows the reply, `server.mjs` and `phone.html` are the phone page. They use Herdr's `hc` command and read Claude
  Code's own transcript files.
- `helpers/voice.mjs` reads replies aloud with [Phonon](https://huggingface.co/gradium/phonon-31m-en), and `helpers/skill` is the
  small skill that teaches agents to answer in words that sound good. It goes into `~/.claude/skills/lasso` only if you turn it on.
- On your Mac: the speech model and the phone's secret key in `~/Library/Application Support/Herd Lasso`, a log without your
  words in `~/Library/Logs/HerdLasso.log`.

## Build

`./build.sh` makes `build/Herd Lasso.app`; `./build.sh install` also puts it in `~/Applications` and starts it. Needs Xcode.

Checks that ask for nothing and send nothing: `build/Herd Lasso.app/Contents/MacOS/HerdHerdLasso --demo some-16khz.wav out-folder`
(the bar) and `--setup-demo out-folder` (every setup screen).
