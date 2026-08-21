# =============================================================================
# TECH//NEXUS — production image
#
# Multi-stage so the final image carries the compiled server and nothing else:
# no source, no dev dependencies, no build toolchain.
#
# Build it through docker-compose, which passes the build arguments below from
# your .env file. Building with plain `docker build` and no arguments produces
# an image whose browser bundle has no Supabase credentials — see the note on
# the build stage.
# =============================================================================

# ---- dependencies -----------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app

# Only the manifests, so this layer is cached until dependencies actually
# change rather than on every source edit.
COPY package.json package-lock.json ./
RUN npm ci

# ---- build ------------------------------------------------------------------
FROM node:22-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# NEXT_PUBLIC_* variables are inlined into the browser bundle during
# `next build` — they are NOT read at runtime. They therefore have to be
# present here, as build arguments, or the deployed app ships with an empty
# Supabase URL and silently falls back to the in-process store.
#
# Both values are public by design: the anon key is meant to reach the browser
# and row-level security is what actually protects the data. The service-role
# key is deliberately absent from this stage — it is runtime-only.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY

ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- runtime ----------------------------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Run as a non-root user. Nothing in the image needs write access.
RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

# `standalone` contains the server and its pruned dependency tree; static and
# public are served alongside it.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000

# The app has no /api/health route, so readiness is judged by the login page —
# it is public, server-rendered, and touches the database through the session
# check, which makes it a real signal rather than a static 200.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://127.0.0.1:3000/login || exit 1

CMD ["node", "server.js"]
