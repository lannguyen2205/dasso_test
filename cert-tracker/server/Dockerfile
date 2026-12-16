# Build stage: compiles the release binary. Dependencies are built in their own layer first so
# that changing only src/ does not rebuild them.
FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && echo "" > src/lib.rs \
    && cargo build --release --locked \
    && rm -rf src
COPY migrations ./migrations
COPY src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

FROM debian:bookworm-slim
RUN useradd --system --create-home app && mkdir /data && chown app /data
COPY --from=build /src/target/release/cert-tracker-server /usr/local/bin/cert-tracker-server
USER app
ENV PORT=4005 \
    DATABASE_URL=sqlite:///data/cert-tracker.db \
    RUST_LOG=info,tower_http=info
VOLUME /data
EXPOSE 4005
CMD ["cert-tracker-server"]
