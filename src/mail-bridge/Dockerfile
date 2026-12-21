# Build (läuft auf der Plattform des Build-Rechners und kompiliert für die
# Zielplattform; so sind Multi-Arch-Images ohne Emulation schnell)
FROM --platform=$BUILDPLATFORM golang:1.24-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /mail-bridge .

# Laufzeit: statisches Binary, CA-Zertifikate, ohne Shell, als nicht-root
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /mail-bridge /mail-bridge
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/mail-bridge"]
