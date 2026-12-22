FROM node:22-slim AS page
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY super super
RUN node super/build.mjs --out /page

FROM rust:1.97-slim AS build
WORKDIR /src
COPY super/sim super/sim
COPY super/tools/sim super/tools/sim
COPY super/server super/server
RUN cd super/server && cargo build --release --locked

FROM debian:stable-slim
COPY --from=build /src/super/server/target/release/super-server /super-server
COPY --from=page /page /page
RUN mkdir /logs && chown nobody /logs
ENV PORT=8080 PAGE=/page LOGS=/logs
USER nobody
EXPOSE 8080
CMD ["/super-server"]
