# Skills for AI agents

If you use Claude Code, Codex or another agent, these teach it what I learned with this board. You don't need them, the [guide](../bios/README.md) works without AI.

| Skill | What it's for | Tested |
|---|---|---|
| [bios-mod](bios-mod/SKILL.md) | "Make me a BIOS for my mini PC". Goes from reading your chip to a checked `bios.bin` with newer microcode and the hidden menus. Uses the same code as the [web builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/). | On the [eight BIOS versions](../docs/bios-builder/README.md#what-it-was-tested-with) of the web builder, on a computer. Agents that had never seen it got two jobs: a normal build, and a rushed "just flash it" on a pretend chip. With the skill nothing was flashed, without it the agent made up the Boot Guard value and flashed. No file from it has been on a real chip. |
| [aptio-setup](aptio-setup/SKILL.md) | Reads and changes the BIOS Setup over the serial port, so the agent can do it without a screen or keyboard. | On recordings of my BKHD 1744NP-12 and on a pretend Setup, also by agents that had never seen it and with a cable that loses keys. I used an earlier version on the real board for weeks, this cleaned-up one hasn't been on it yet. |

Neither one flashes or saves without asking you. Still, read what your agent wants to do before you say yes. A bad flash needs a [programmer](https://vttc08.github.io/BKHD-1744NP-12/ch341a/) to fix.

## Install

Clone the repo and link the skills, `bios-mod` needs the rest of the repo:

```bash
git clone https://github.com/vttc08/BKHD-1744NP-12
cd BKHD-1744NP-12
mkdir -p ~/.claude/skills
ln -s "$PWD/skills/bios-mod" "$PWD/skills/aptio-setup" ~/.claude/skills/      # Codex: ~/.agents/skills
```

On Windows, or with another agent, open the cloned folder and tell it: "read skills/bios-mod/SKILL.md and help me with my BIOS".

`bios-mod` needs Node 20. `aptio-setup` needs Python 3 with `pip install pyserial pyte`.

## Other skills I used

- [REA](https://github.com/morluto/rea) for taking the BIOS modules apart, eg. to find out what checks the firmware at boot
- [superpowers](https://github.com/obra/superpowers), mostly its debugging skill, which makes the agent find the cause before it changes something
