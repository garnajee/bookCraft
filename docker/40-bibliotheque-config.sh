#!/bin/sh
# Writes the runtime configuration from the docker-compose environment variables.
set -e
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
# WebDAV relay: DAV_PROXY_TARGET = one or more server addresses separated by commas
# (e.g. "https://cloud.example.com,https://nas.local:8443"). Only these servers can be reached through /dav-proxy/.
PROXY=""
HOSTS=""
rm -f /etc/nginx/bibliotheque/dav-proxy*.conf
if [ -n "$DAV_PROXY_TARGET" ]; then
  PROXY="/dav-proxy"
  RESOLVERS=$(awk '/^nameserver/ && $2 !~ /:/ {printf "%s ", $2}' /etc/resolv.conf)
  [ -z "$RESOLVERS" ] && RESOLVERS="1.1.1.1 8.8.8.8"
  i=0
  for T in $(echo "$DAV_PROXY_TARGET" | tr ',' ' '); do
    T="${T%/}"
    H="${T#*://}"; H="${H%%/*}"
    [ -z "$H" ] && continue
    i=$((i+1))
    HOSTS="${HOSTS:+$HOSTS,}$H"
    # Address resolved at request time: an unreachable server never prevents the site from starting.
    cat > /etc/nginx/bibliotheque/dav-proxy-$i.conf <<CONF
location /dav-proxy/$H/ {
  resolver $RESOLVERS valid=60s ipv6=off;
  set \$dav_up_$i "$T";
  set \$dav_path_$i "/";
  if (\$request_uri ~ "^/dav-proxy/$H(/.*)\$") { set \$dav_path_$i \$1; }
  proxy_pass \$dav_up_$i\$dav_path_$i;
  proxy_set_header Host $H;
  proxy_ssl_server_name on;
  proxy_pass_request_headers on;
  proxy_request_buffering off;
  proxy_hide_header Access-Control-Allow-Origin;
}
CONF
  done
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
  bookfinderProxy: "/bookfinder-proxy",
  davProxy: "$PROXY",
  davProxyHosts: "$HOSTS"
}
JS
