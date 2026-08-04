# --- deps: install once, cached across builds ---
FROM node:22-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

# --- dev: hot-reload via tsx, used by docker-compose for local dev ---
FROM node:22-slim AS dev
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package*.json ./
COPY . .
CMD ["npx", "tsx", "watch", "src/server.ts"]

# --- build: compile TypeScript ---
FROM node:22-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# --- runtime: small final image, prod deps only ---
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist

EXPOSE 3000
CMD ["node", "dist/server.js"]

# What's going on here

# FROM node:22-slim AS deps — every stage starts from a base image. node:22-slim is the official Node 22 image, -slim meaning a smaller variant (less pre-installed OS junk) than the default. AS deps names this stage so later stages can reference it.

# WORKDIR /app — sets the working directory inside the container. Every following COPY/RUN happens relative to /app. This has nothing to do with your local folder — it's a fresh filesystem inside the container.

# COPY package*.json ./ — copies just package.json (and package-lock.json) into the container, before copying the rest of your source. This is deliberate, for caching: Docker caches each layer, and if package.json hasn't changed since your last build, Docker skips re-running npm ci entirely and reuses the cached node_modules. If we copied all the source first, any code change would invalidate the cache and force a full reinstall every time.

# RUN npm ci — like npm install, but stricter: it installs exactly what's in package-lock.json and fails if the lockfile and package.json are out of sync. Preferred in reproducible/CI-like environments, which is what a container build is.

# The dev stage — builds on top of deps (COPY --from=deps), copies your actual source code (COPY . .), and its CMD runs tsx watch — the same hot-reload dev command you already use locally. This is the stage docker-compose.yml will target, so editing files on your machine (via a bind mount, explained below) triggers a live reload inside the container.

# The build stage — same idea, but runs npm run build (your tsc compile step) instead of starting a dev server. Produces a dist/ folder.

# The runtime stage — the "real" production image. It deliberately does not copy your TypeScript source or devDependencies — just package*.json, then npm ci --omit=dev (skips typescript, tsx, etc.), then the already-compiled dist/ from the build stage. Smaller, leaner image, no build tools baked in. You won't use this stage day-to-day, but it's what you'd deploy to Fly.io/Railway later.

# EXPOSE 3000 — documentation, not functional; it says "this container listens on port 3000." Actual port publishing happens in docker-compose.yml.

# CMD [...] — the default command run when the container starts, using the JSON-array ("exec") form, which is preferred over a plain string because it doesn't invoke a shell unnecessarily.