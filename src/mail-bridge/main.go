// mail-bridge stellt die PDF-Anhänge eines IMAP-Postfachs über eine kleine
// HTTP-API bereit, da Browser-Erweiterungen kein IMAP sprechen können.
//
//	GET /healthz                  → 200, ohne Anmeldung
//	GET /v1/attachments           → JSON-Liste der PDF-Anhänge
//	GET /v1/attachments/{id}      → Inhalt des Anhangs (application/pdf)
//	POST /v1/attachments/{id}/keyword
//	                              → setzt an der Nachricht des Anhangs ein
//	                                Schlagwort; Body {"keyword": "erledigt"},
//	                                Antwort 204
//
// Der IMAP-Server ist fest konfiguriert; jeder Benutzer meldet sich mit
// seinen eigenen IMAP-Zugangsdaten an, die per HTTP Basic Auth
// ("Authorization: Basic …") mit jeder Anfrage übertragen werden.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"
)

// Verzögerung nach einer abgelehnten Anmeldung (bremst das Durchprobieren von Passwörtern).
var authFailureDelay = time.Second

type config struct {
	listenAddr string
	imap       IMAPConfig
}

func loadConfig() (config, error) {
	cfg := config{
		listenAddr: envOr("LISTEN_ADDR", ":8080"),
		imap: IMAPConfig{
			Addr:     os.Getenv("IMAP_ADDR"),
			Security: envOr("IMAP_SECURITY", "tls"),
			Mailbox:  envOr("IMAP_MAILBOX", "INBOX"),
		},
	}
	maxMessages, err := strconv.ParseUint(envOr("MAX_MESSAGES", "500"), 10, 32)
	if err != nil {
		return cfg, fmt.Errorf("MAX_MESSAGES: %w", err)
	}
	cfg.imap.MaxMessages = uint32(maxMessages)

	if cfg.imap.Addr == "" {
		return cfg, errors.New("fehlende Umgebungsvariable: IMAP_ADDR")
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

type mailSource interface {
	ListPDFAttachments(ctx context.Context, creds Credentials) ([]Attachment, error)
	Download(ctx context.Context, creds Credentials, id string) (string, []byte, error)
	AddKeyword(ctx context.Context, creds Credentials, id, keyword string) error
}

// newHandler baut die HTTP-Routen auf. `mb` ist ein Interface, damit sich der
// Handler ohne IMAP-Server testen lässt.
func newHandler(mb mailSource) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	mux.Handle("GET /v1/attachments", withCredentials(func(w http.ResponseWriter, r *http.Request, creds Credentials) {
		list, err := mb.ListPDFAttachments(r.Context(), creds)
		if err != nil {
			writeMailError(w, r, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"attachments": list})
	}))
	mux.Handle("GET /v1/attachments/{id}", withCredentials(func(w http.ResponseWriter, r *http.Request, creds Credentials) {
		filename, data, err := mb.Download(r.Context(), creds, r.PathValue("id"))
		if err != nil {
			writeMailError(w, r, err)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		_, _ = w.Write(data)
	}))
	mux.Handle("POST /v1/attachments/{id}/keyword", withCredentials(func(w http.ResponseWriter, r *http.Request, creds Credentials) {
		var body struct {
			Keyword string `json:"keyword"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&body); err != nil {
			writeError(w, r, http.StatusBadRequest, errors.New("Body muss JSON der Form {\"keyword\": \"…\"} sein"))
			return
		}
		if err := mb.AddKeyword(r.Context(), creds, r.PathValue("id"), body.Keyword); err != nil {
			writeMailError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	return mux
}

// withCredentials liest die IMAP-Zugangsdaten aus dem Authorization-Header.
func withCredentials(next func(http.ResponseWriter, *http.Request, Credentials)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		user, password, ok := r.BasicAuth()
		if !ok || user == "" || password == "" {
			writeError(w, r, http.StatusUnauthorized, errors.New("Zugangsdaten fehlen"))
			return
		}
		next(w, r, Credentials{User: user, Password: password})
	})
}

func writeMailError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrAuth):
		time.Sleep(authFailureDelay)
		writeError(w, r, http.StatusUnauthorized, err)
	case errors.Is(err, ErrNotFound):
		writeError(w, r, http.StatusNotFound, err)
	case errors.Is(err, ErrInvalidKeyword):
		writeError(w, r, http.StatusBadRequest, err)
	case errors.Is(err, ErrKeywordsUnsupported):
		writeError(w, r, http.StatusConflict, err)
	default:
		writeError(w, r, http.StatusBadGateway, err)
	}
}

func writeError(w http.ResponseWriter, r *http.Request, status int, err error) {
	slog.Warn("Anfrage fehlgeschlagen", "path", r.URL.Path, "status", status, "error", err)
	if status == http.StatusUnauthorized {
		// Bewusst nicht "Basic": sonst könnten Browser einen Anmeldedialog zeigen.
		w.Header().Set("WWW-Authenticate", `MailBridge realm="mail-bridge"`)
	}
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
		Handler:           newHandler(&Mailbox{cfg: cfg.imap}),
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
