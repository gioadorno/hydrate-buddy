# Hydrate Buddy 💧

A small animated water-droplet that sits on your desktop and reminds you to
**drink water every 30 minutes** and **stand up at least once an hour**.

- The water inside the buddy drains as your next drink gets closer.
- When a reminder is due, the buddy wobbles (water) or jumps (stand up), you get a desktop
  notification and a soft sound, and the bubble shows **Done ✓** and **5 min** buttons.
- It repeats the reminder every 10 minutes until you answer it. Counts reset every day.

## Install

```bash
./install.sh
```

This adds a `hydrate-buddy` launcher in `~/.local/bin`, an app-launcher entry, and on
Hyprland a window rule (floating, pinned, bottom-right, doesn't take focus), a
**Super+Alt+B** toggle and autostart. Your previous config is saved as
`hyprland.lua.before-hydrate-buddy`. Remove everything with `./install.sh --uninstall`.

## Use

| Action | How |
| --- | --- |
| Hide / show | **Super+Alt+B**, the ✕ button on hover, or `hydrate-buddy --toggle` |
| Move it | Unlock (🔓 button on hover, or right-click → uncheck "Lock position"), then drag the buddy anywhere — even to another screen |
| Lock it in place | Click the 🔒 button or right-click → "Lock position". It remembers the spot across hide/show and restarts |
| Put it back in the corner | Right-click → "Reset position" |
| Menu (intervals, goal, sound, pause, quit) | Right-click the buddy or click ⋯ |
| Log water/stand without a reminder | Right-click → "I drank water" / "I stood up" |
| Test a reminder | `hydrate-buddy --nudge-water` or `hydrate-buddy --nudge-stand` |

Settings are stored in `~/.config/hydrate-buddy/state.json`.
