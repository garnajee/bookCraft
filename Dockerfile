# Stage 1: build the site
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG GOOGLE_BOOKS_KEY=""
ENV VITE_GOOGLE_BOOKS_KEY=${GOOGLE_BOOKS_KEY}
RUN npm test && npx vite build && node scripts/postbuild.mjs

# Stage 2: serve the static files
FROM nginx:1.27-bookworm
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/bookfinder/browsers
COPY docker/bookfinder/requirements.txt /opt/bookfinder/requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv tini libatomic1 \
    && python3 -m venv /opt/bookfinder/venv \
    && /opt/bookfinder/venv/bin/pip install --no-cache-dir -r /opt/bookfinder/requirements.txt \
    && /opt/bookfinder/venv/bin/python -m playwright install --with-deps --only-shell chromium \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
COPY docker/bookfinder/service.py docker/bookfinder/metadata.py docker/bookfinder/entrypoint.sh /opt/bookfinder/
COPY docker/bookfinder/tests /opt/bookfinder/tests
COPY tests/fixtures/bookfinder-isbn.html /opt/bookfinder/tests/fixtures/bookfinder-isbn.html
RUN /opt/bookfinder/venv/bin/python -m unittest discover -s /opt/bookfinder/tests \
    && chmod +x /opt/bookfinder/entrypoint.sh
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-bibliotheque-config.sh /docker-entrypoint.d/40-bibliotheque-config.sh
RUN chmod +x /docker-entrypoint.d/40-bibliotheque-config.sh && mkdir -p /etc/nginx/bibliotheque
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/opt/bookfinder/entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
