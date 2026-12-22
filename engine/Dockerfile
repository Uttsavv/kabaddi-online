FROM rust:1.97-slim AS build
WORKDIR /src
COPY engine .
RUN cargo build --release --locked -p kabaddi-server
FROM debian:stable-slim
COPY --from=build /src/target/release/kabaddi-server /kabaddi-server
COPY game/index.html /index.html
ENV PORT=8080 GAME_PAGE=/index.html
USER nobody
EXPOSE 8080
CMD ["/kabaddi-server"]
