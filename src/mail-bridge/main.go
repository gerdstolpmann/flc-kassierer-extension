// mail-bridge stellt die PDF-Anhänge eines IMAP-Postfachs über eine kleine
// HTTP-API bereit, da Browser-Erweiterungen kein IMAP sprechen können.
//
//	GET /healthz                  → 200, ohne Anmeldung
//	GET /v1/attachments           → JSON-Liste der PDF-Anhänge
//	GET /v1/attachments/{id}      → Inhalt des Anhangs (application/pdf)
//
// Alle /v1-Aufrufe erfordern "Authorization: Bearer <BRIDGE_TOKEN>".
package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type config struct {
	listenAddr string
	token      string
	imap       IMAPConfig
}

func loadConfig() (config, error) {
	cfg := config{
		listenAddr: envOr("LISTEN_ADDR", ":8080"),
		token:      os.Getenv("BRIDGE_TOKEN"),
		imap: IMAPConfig{
			Addr:     os.Getenv("IMAP_ADDR"),
			Security: envOr("IMAP_SECURITY", "tls"),
			User:     os.Getenv("IMAP_USER"),
			Password: os.Getenv("IMAP_PASSWORD"),
			Mailbox:  envOr("IMAP_MAILBOX", "INBOX"),
		},
	}
	maxMessages, err := strconv.ParseUint(envOr("MAX_MESSAGES", "500"), 10, 32)
	if err != nil {
		return cfg, fmt.Errorf("MAX_MESSAGES: %w", err)
	}
	cfg.imap.MaxMessages = uint32(maxMessages)

	var missing []string
	for name, value := range map[string]string{
		"BRIDGE_TOKEN": cfg.token, "IMAP_ADDR": cfg.imap.Addr,
		"IMAP_USER": cfg.imap.User, "IMAP_PASSWORD": cfg.imap.Password,
	} {
		if value == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		return cfg, fmt.Errorf("fehlende Umgebungsvariablen: %s", strings.Join(missing, ", "))
	}
	if len(cfg.token) < 32 {
		return cfg, errors.New("BRIDGE_TOKEN muss mindestens 32 Zeichen lang sein")
	}
	if cfg.imap.Security != "tls" && cfg.imap.Security != "starttls" {
		return cfg, errors.New(`IMAP_SECURITY muss "tls" oder "starttls" sein`)
	}
	return cfg, nil
}

func envOr(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

// newHandler baut die HTTP-Routen auf. `mb` ist ein Interface, damit sich der
// Handler ohne IMAP-Server testen lässt.
func newHandler(token string, mb mailSource) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	mux.Handle("GET /v1/attachments", requireToken(token, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		list, err := mb.ListPDFAttachments(r.Context())
		if err != nil {
			writeError(w, r, http.StatusBadGateway, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"attachments": list})
	})))
	mux.Handle("GET /v1/attachments/{id}", requireToken(token, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		filename, data, err := mb.Download(r.Context(), r.PathValue("id"))
		switch {
		case errors.Is(err, ErrNotFound):
			writeError(w, r, http.StatusNotFound, err)
			return
		case err != nil:
			writeError(w, r, http.StatusBadGateway, err)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		_, _ = w.Write(data)
	})))
	return mux
}

type mailSource interface {
	ListPDFAttachments(ctx context.Context) ([]Attachment, error)
	Download(ctx context.Context, id string) (string, []byte, error)
}

func requireToken(token string, next http.Handler) http.Handler {
	want := sha256.Sum256([]byte(token))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		gotHash := sha256.Sum256([]byte(got))
		if !ok || subtle.ConstantTimeCompare(gotHash[:], want[:]) != 1 {
			w.Header().Set("WWW-Authenticate", "Bearer")
			writeError(w, r, http.StatusUnauthorized, errors.New("ungültiges oder fehlendes Token"))
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

func writeError(w http.ResponseWriter, r *http.Request, status int, err error) {
	slog.Warn("Anfrage fehlgeschlagen", "path", r.URL.Path, "status", status, "error", err)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
}

func main() {
	cfg, err := loadConfig()
	if err != nil {
		slog.Error("Konfiguration ungültig", "error", err)
		os.Exit(1)
	}
	srv := &http.Server{
		Addr:              cfg.listenAddr,
		Handler:           newHandler(cfg.token, &Mailbox{cfg: cfg.imap}),
		ReadHeaderTimeout: 10 * time.Second,
		WriteTimeout:      2 * time.Minute,
		IdleTimeout:       time.Minute,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	slog.Info("mail-bridge gestartet", "addr", cfg.listenAddr, "imap", cfg.imap.Addr, "mailbox", cfg.imap.Mailbox)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("Server beendet", "error", err)
		os.Exit(1)
	}
}
