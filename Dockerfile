# Étape 1 : construction du site
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG GOOGLE_BOOKS_KEY=""
ENV VITE_GOOGLE_BOOKS_KEY=${GOOGLE_BOOKS_KEY}
RUN npx vite build && node scripts/postbuild.mjs

# Étape 2 : service des fichiers statiques
FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-bibliotheque-config.sh /docker-entrypoint.d/40-bibliotheque-config.sh
RUN chmod +x /docker-entrypoint.d/40-bibliotheque-config.sh && mkdir -p /etc/nginx/bibliotheque
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
