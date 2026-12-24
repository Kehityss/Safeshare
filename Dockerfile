# Stage 1: Build React + Vite frontend
FROM node:22-alpine AS web-builder
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Stage 2: Build Rust binary with embedded web/dist
FROM rust:1.86-alpine AS rust-builder
RUN apk add --no-cache musl-dev
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY src ./src
COPY --from=web-builder /app/web/dist ./web/dist
RUN cargo build --release

# Stage 3: Minimal runtime
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=rust-builder /app/target/release/safeshare /usr/local/bin/safeshare
ENV HOST=0.0.0.0
ENV PORT=8080
ENV DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8080
CMD ["safeshare"]
