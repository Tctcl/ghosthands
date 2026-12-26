# Builds the site and serves it as plain files. Build from the repository root: the docs live in site/.
#   docker build -f web/Dockerfile -t ghosthands-website .
FROM node:26.15.0-alpine AS build
RUN npm install --global pnpm@12.29.0
WORKDIR /repo/web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY site ../site
COPY web ./
# The address for the imprint. Set these as build variables where the site is deployed, never in this repository.
ARG IMPRINT_STREET
ARG IMPRINT_CITY
ARG IMPRINT_EMAIL
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build && pnpm check:links

FROM nginx:alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/web/out /usr/share/nginx/html
EXPOSE 80
