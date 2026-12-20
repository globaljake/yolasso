# Herd Lasso, version one

A free, open-source Mac app for Herdr users, and a phone-only version for Linux servers. It mirrors the Herdr on the computer it's installed on: that computer's agents, and those on any machine added to its Herdr.

1. [x] One app with no outside folders.
2. [x] Setup window: welcome, permissions, your talk key, try it, pick an agent.
3. [x] Voice: Phonon 31M (Gradium, Apache 2.0) inside the app, 8 voices, "Pick a voice" screen. Chosen by a test
       (checks/voice-sentences.txt): Harper and Juniper clearest. checks/voice.mjs tests how replies are put into words.
4. [x] Talk-back skill (helpers/skill, lasso-converse), always on: conversation is the point. An agent that doesn't know it yet gets the words again.
   [x] Phone setup with Tailscale, in the setup window and the menu. Not tested: a Tailscale account that has never used Serve.
   [x] Linux: install.sh and the `herdlasso` command. Tested on Ubuntu 24.04 (x64, WSL); not on ARM, or where Tailscale is missing.
   [x] Any agent, not just Claude Code (helpers/chats.mjs). Tested with the real programs and a pretend model: Codex 0.179,
       OpenCode 1.19 and 2.6, Gemini CLI, Pi 1.10, Qwen Code 0.29. Checks: checks/chats.mjs. Known limits: two Codex, OpenCode 1,
       Pi or Gemini agents in one folder can be mixed up in Watch after one starts a new chat (talking to them can't).
   [x] Agents on the other machines in your Herdr, in the order of its window (helpers/places.mjs). Tested with Claude Code on
       Linux. OpenCode there gets your words, but its answer can only be read in its terminal.
5. [ ] Try it on a Mac that has never had any of this.
6. [ ] Go through Handy's code (MIT) and bug reports as a checklist of edge cases: Bluetooth and unplugged microphones,
       sleep and wake, other keyboards, two apps on one key.
7. [ ] Release: name check, our license, Developer ID signing and notarizing, download page, updates.



## To settle before release

- Name: Herd Lasso, chosen 2026-12-19. No app or GitHub project found with it. Still to do: a trademark check and a web address.
  We say "works with Herdr", and don't use Herdr's logo or look official.
- Licenses: Herdr is Apache 2.0, and we only call its command. transcribe.cpp is MIT (notice included). Node is MIT
  (included). The speech model is under NVIDIA's Open Model License; people download it from Hugging Face, we don't ship it.
