FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# Copy the package files first so Docker can reuse the installed
# dependencies when only the source code changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public

# Do not run as root inside the container.
USER node

EXPOSE 3000
CMD ["node", "src/server.js"]
