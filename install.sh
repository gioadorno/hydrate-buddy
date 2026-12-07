#!/usr/bin/env bash
# Install Hydrate Buddy for the current user.
#   ./install.sh            install / update
#   ./install.sh --uninstall
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
BIN="$HOME/.local/bin/hydrate-buddy"
DESKTOP="$HOME/.local/share/applications/hydrate-buddy.desktop"
ICON="$HOME/.local/share/icons/hicolor/256x256/apps/hydrate-buddy.png"
HYPR_LUA="$HOME/.config/hypr/hyprland.lua"
HYPR_CONF="$HOME/.config/hypr/hyprland.conf"
BEGIN="-- >>> hydrate-buddy >>>"
END="-- <<< hydrate-buddy <<<"
CBEGIN="# >>> hydrate-buddy >>>"
CEND="# <<< hydrate-buddy <<<"

strip_block() { # file begin end
  [ -f "$1" ] && sed -i "\|^$2\$|,\|^$3\$|d" "$1" || true
}

if [ "${1:-}" = "--uninstall" ]; then
  pkill -f "electron $APP_DIR" 2>/dev/null || true
  rm -f "$BIN" "$DESKTOP" "$ICON" "$HOME/.config/autostart/hydrate-buddy.desktop"
  strip_block "$HYPR_LUA" "$BEGIN" "$END"
  strip_block "$HYPR_CONF" "$CBEGIN" "$CEND"
  command -v hyprctl >/dev/null && hyprctl reload >/dev/null || true
  echo "Hydrate Buddy uninstalled (settings kept in ~/.config/hydrate-buddy)."
  exit 0
fi

echo "→ Installing dependencies"
(cd "$APP_DIR" && npm install --no-audit --no-fund --silent)

echo "→ Creating launcher $BIN"
mkdir -p "$(dirname "$BIN")"
cat > "$BIN" <<EOF
#!/bin/sh
# Hydrate Buddy launcher. Extra args: --toggle | --hide
exec "$APP_DIR/node_modules/electron/dist/electron" "$APP_DIR" "\$@" >/dev/null 2>&1
EOF
chmod +x "$BIN"

echo "→ Adding app launcher entry + icon"
mkdir -p "$(dirname "$DESKTOP")" "$(dirname "$ICON")"
cp "$APP_DIR/assets/icon.png" "$ICON"
cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Hydrate Buddy
Comment=Reminds you to drink water and stand up
Exec=$BIN --toggle
Icon=hydrate-buddy
Terminal=false
Categories=Utility;
StartupWMClass=hydrate-buddy
Actions=Show;Hide;

[Desktop Action Show]
Name=Show avatar
Exec=$BIN

[Desktop Action Hide]
Name=Hide avatar
Exec=$BIN --hide
EOF
command -v update-desktop-database >/dev/null && update-desktop-database "$(dirname "$DESKTOP")" 2>/dev/null || true

if [ -f "$HYPR_LUA" ]; then
  echo "→ Adding Hyprland rule, Super+Alt+B toggle and autostart to $HYPR_LUA"
  cp "$HYPR_LUA" "$HYPR_LUA.before-hydrate-buddy"
  strip_block "$HYPR_LUA" "$BEGIN" "$END"
  cat >> "$HYPR_LUA" <<EOF
$BEGIN
hl.window_rule({
    name = "hydrate-buddy",
    match = { class = "^(hydrate-buddy)\$" },
    float = true,
    pin = true,
    no_initial_focus = true,
    no_shadow = true,
    no_blur = true,
    border_size = 0,
    move = "monitor_w-264 monitor_h-364",
})
hl.bind("SUPER + ALT + B", hl.dsp.exec_cmd("$BIN --toggle"))
hl.on("hyprland.start", function()
    hl.exec_cmd("$BIN")
end)
$END
EOF
  hyprctl reload >/dev/null
  sleep 0.5
  ERR="$(hyprctl configerrors 2>/dev/null || true)"
  if [ -n "$ERR" ] && echo "$ERR" | grep -qi "hydrate\|no_initial_focus\|no_shadow\|no_blur\|border_size"; then
    echo "!! Hyprland reported config errors:"; echo "$ERR"
  fi
elif [ -f "$HYPR_CONF" ]; then
  echo "→ Adding Hyprland rules to $HYPR_CONF"
  strip_block "$HYPR_CONF" "$CBEGIN" "$CEND"
  cat >> "$HYPR_CONF" <<EOF
$CBEGIN
windowrule = float on, pin on, no_initial_focus on, no_shadow on, no_blur on, border_size 0, move (monitor_w-264) (monitor_h-364), match:class ^(hydrate-buddy)\$
bind = SUPER ALT, B, exec, $BIN --toggle
exec-once = $BIN
$CEND
EOF
  hyprctl reload >/dev/null || true
else
  echo "→ Adding XDG autostart entry"
  mkdir -p "$HOME/.config/autostart"
  sed "s|Exec=$BIN --toggle|Exec=$BIN|" "$DESKTOP" > "$HOME/.config/autostart/hydrate-buddy.desktop"
fi

echo "✓ Installed. Launch 'Hydrate Buddy' from your app launcher, or run: hydrate-buddy"
echo "  Toggle the avatar with Super+Alt+B (Hyprland) or: hydrate-buddy --toggle"
