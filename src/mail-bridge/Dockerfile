# Build
FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /mail-bridge .

# Laufzeit: statisches Binary, CA-Zertifikate, ohne Shell, als nicht-root
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /mail-bridge /mail-bridge
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/mail-bridge"]
