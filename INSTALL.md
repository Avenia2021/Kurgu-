# Installing kurgu (written for an AI agent; people can follow it, too)

kurgu is a video editor that is driven from the command line, with a window for people. It runs on Windows 11 and is not tried elsewhere.
Tell the user what you are about to install before you do it, and leave out what is there already.

1. **What it needs:** Node 22 or newer (`node --version`; tried with 24), ffmpeg and ffprobe (`ffmpeg -version`; tried with 9.1), git. If one is missing, ask the user, then:
   `winget install OpenJS.NodeJS.LTS`, `winget install Gyan.FFmpeg`, `winget install Git.Git`. Open a new terminal afterwards.
2. **Get it:** `git clone <the address of this repository> kurgu`, then `cd kurgu`. There is nothing to build and no package to download.
3. **Is the computer ready:** `node bin/kurgu.mjs doctor`. Do what it says until it is content.
4. **Make it a command:** `npm link`. Without it, `node "<this folder>/bin/kurgu.mjs"` does the same.
5. **Teach yourself:** `kurgu install-skill --claude` (Claude Code) or `--antigravity`. Any other agent reads `skill/kurgu/SKILL.md` from the beginning
   to the end before the first edit.
6. **The window, if the user wants one:** `kurgu app --icon` puts it on the desktop.
7. **Try it** in a folder with videos, never in this one: `kurgu -C "<folder>" ingest <a video>`, then `kurgu -C "<folder>" sources`.

Sign-ins (Claude Code, ChatGPT, Google) and keys are the user's own business: never ask for them and never type them in.
kurgu never writes to the user's recordings. It sends nothing anywhere until the user has said yes to that in the window.

To change kurgu itself, read `AGENTS.md`, then `CONTRIBUTING.md`.
