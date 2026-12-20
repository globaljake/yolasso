# Yo Lasso, version one

A free, open-source Mac app for Herdr and Rex users, and a phone-only version for Linux servers. It mirrors the Herdr and Rex on the computer it's installed on: that computer's agents, and those on any machine added to them.

1. [x] One app with no outside folders.
2. [x] Setup window: welcome, permissions, your talk key, try it, pick an agent.
3. [x] Voice: Phonon 31M (Gradium, Apache 2.0) inside the app, 8 voices, "Pick a voice" screen. Chosen by a test
       (checks/voice-sentences.txt): Harper and Juniper clearest. checks/voice.mjs tests how replies are put into words.
4. [x] Talk-back skill (helpers/skill, yolasso-converse), always on: conversation is the point. An agent gets a plain note with the words until its chat lists the skill.
   [x] Phone setup with Tailscale, in the setup window and Settings. Not tested: a Tailscale account that has never used Serve.
   [x] Linux: install.sh and the `yolasso` command. Tested on Ubuntu 24.04 (x64, WSL); not on ARM, or where Tailscale is missing.
   [x] Any agent, not just Claude Code (helpers/chats.mjs). Tested with the real programs and a pretend model: Codex 0.179,
       OpenCode 1.19 and 2.6, Gemini CLI, Pi 1.10, Qwen Code 0.29. Checks: checks/chats.mjs. Known limits: two Codex, OpenCode 1,
       Pi or Gemini agents in one folder can be mixed up on the phone after one starts a new chat (talking to them can't).
   [x] Agents on the other machines in your Herdr, in the order of its window (helpers/places.mjs). Tested with Claude Code on
       Linux. OpenCode there gets your words, but its answer can only be read in its terminal.
   [x] Quick answers: long jobs go to a background helper, and the app reads out the result when it comes. Tested with Claude Code
       on this Mac and on Linux. Not tested: a phone that was locked meanwhile, and other agents' helpers.
   [x] An agent can ask the app for the list of agents, and move you to the latest one or one that needs you. "Latest" is who last
       did or said something, by its chat; Herdr's own time starts again when its server restarts.
   [x] Rex as well as Herdr (helpers/terminals.mjs, rex.mjs). Tested with Claude Code in Rex 1.0.1, on this Mac and on Linux,
       over ssh and with only a Tailscale address. Not tested: other agents in Rex, Windows hosts, and a computer with only Rex.
   [x] 0.5: a Settings window, and only what you need all the time in the menu. The bar shows the conversation in lassos, small at a
       glance or opened to all of it, and you can click it, drag it and swipe it away. Each agent can have its own voice, with 34 more to
       add. Switching agents is instant, and then you hear its last message. Needs macOS 15, as the voice's program does. Not tested: more than one screen, Linux on real hardware
       since 0.4 (the update was tested on a Mac with a pretend systemd and Tailscale).
5. [ ] Try it on a Mac that has never had any of this.
6. [ ] Go through Handy's code (MIT) and bug reports as a checklist of edge cases: Bluetooth and unplugged microphones,
       sleep and wake, other keyboards, two apps on one key.
7. [ ] Release: trademark check, Developer ID signing and notarizing, download page, updates.
   [x] Our license: MIT.

## To settle before release

- Name: Yo Lasso, chosen 2026-12-19. "Lasso" alone is taken by two Mac apps. A quick search found no app called Yo Lasso. Still to do: a trademark check and a web address.
  We say "works with Herdr and Rex", and don't use their logos or look official.
- Licenses: Herdr is Apache 2.0, and we only call its command. transcribe.cpp is MIT (notice included). Node is MIT
  (included). The voice is Apache 2.0, and its program is built from many open-source parts (THIRD-PARTY-PTTS.txt). The speech model is under NVIDIA's Open Model License; people download it from Hugging Face, we don't ship it.
