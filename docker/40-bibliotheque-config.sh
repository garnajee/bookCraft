#!/bin/sh
# Écrit la configuration d'exécution depuis les variables d'environnement du docker-compose.
set -e
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
PROXY=""
if [ -n "$DAV_PROXY_TARGET" ]; then
  PROXY="/dav-proxy"
  cat > /etc/nginx/bibliotheque/dav-proxy.conf <<CONF
location /dav-proxy/ {
  proxy_pass ${DAV_PROXY_TARGET%/}/;
  proxy_set_header Host \$proxy_host;
  proxy_ssl_server_name on;
  proxy_pass_request_headers on;
  proxy_request_buffering off;
  proxy_hide_header Access-Control-Allow-Origin;
}
CONF
else
  rm -f /etc/nginx/bibliotheque/dav-proxy.conf
fi
cat > /usr/share/nginx/html/config.js <<JS
window.APP_CONFIG = {
  googleBooksKey: "$(esc "$GOOGLE_BOOKS_KEY")",
  onedriveClientId: "$(esc "$ONEDRIVE_CLIENT_ID")",
  googleClientId: "$(esc "$GOOGLE_CLIENT_ID")",
  dropboxAppKey: "$(esc "$DROPBOX_APP_KEY")",
  googleNativeClientId: "$(esc "$GOOGLE_NATIVE_CLIENT_ID")",
  docsUrl: "$(esc "$DOCS_URL")",
  notificationsUrl: "$(esc "$NOTIFICATIONS_URL")",
  githubRepo: "$(esc "$GITHUB_REPO")",
  notifyPublicKey: "$(esc "$NOTIFY_PUBLIC_KEY")",
  imgProxy: "/img-proxy",
  davProxy: "$PROXY"
}
JS
