#!/usr/bin/env bash
# Instala o CarPlay Bridge numa placa Linux (Raspberry Pi / Orange Pi).
# Rode como root: sudo ./install.sh [usuario-do-desktop]
set -euo pipefail

APP_DIR=/opt/carplay-bridge
ETC_DIR=/etc/carplay-bridge
DESKTOP_USER="${1:-${SUDO_USER:-pi}}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode como root: sudo ./install.sh" >&2
  exit 1
fi

echo "==> Copiando arquivos para $APP_DIR"
install -d "$APP_DIR" "$APP_DIR/web" "$ETC_DIR"
install -m 644 "$HERE/server.py" "$APP_DIR/server.py"
install -m 644 "$HERE/web/index.html" "$HERE/web/app.js" "$HERE/web/style.css" "$APP_DIR/web/"

if [ ! -f "$ETC_DIR/config.json" ]; then
  echo "==> Criando $ETC_DIR/config.json a partir do exemplo"
  install -m 640 "$HERE/config.example.json" "$ETC_DIR/config.json"
  chown root:"$DESKTOP_USER" "$ETC_DIR/config.json"
else
  echo "==> Mantendo $ETC_DIR/config.json existente"
fi

echo "==> Instalando servico systemd"
sed "s/^User=pi$/User=$DESKTOP_USER/" "$HERE/systemd/carplay-bridge.service" \
  > /etc/systemd/system/carplay-bridge.service
systemctl daemon-reload
systemctl enable --now carplay-bridge.service

echo "==> Instalando kiosk no desktop do usuario $DESKTOP_USER"
HOME_DIR="$(getent passwd "$DESKTOP_USER" | cut -d: -f6)"
install -d "$HOME_DIR/.config/autostart"
cat > "$HOME_DIR/.config/autostart/carplay-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=CarPlay Bridge Kiosk
Comment=Tela do carro
Exec=chromium-browser --kiosk --app=http://127.0.0.1:3001 --noerrdialogs --disable-infobars --check-for-update-interval=31536000
X-GNOME-Autostart-enabled=true
EOF
chown -R "$DESKTOP_USER":"$DESKTOP_USER" "$HOME_DIR/.config/autostart"

echo
echo "Pronto."
echo "1. Abra http://127.0.0.1:3001 e ajuste o comando do motor em Ajustes."
echo "2. Reinicie: sudo systemctl restart carplay-bridge"
echo "3. O kiosk abre no proximo login do desktop."
