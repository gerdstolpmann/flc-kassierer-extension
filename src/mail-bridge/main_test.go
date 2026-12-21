package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeSource kennt einen Benutzer mit einem Anhang.
type fakeSource struct{}

var testCreds = Credentials{User: "kasse@verein.example", Password: "geheim:mit:doppelpunkt"}

func (fakeSource) check(creds Credentials) error {
	if creds != testCreds {
		return ErrAuth
	}
	return nil
}

func (f fakeSource) ListPDFAttachments(_ context.Context, creds Credentials) ([]Attachment, error) {
	if err := f.check(creds); err != nil {
		return nil, err
	}
	return []Attachment{{ID: "1.2.3", Filename: "a.pdf"}}, nil
}

func (f fakeSource) Download(_ context.Context, creds Credentials, id string) (string, []byte, error) {
	if err := f.check(creds); err != nil {
		return "", nil, err
	}
	if id != "1.2.3" {
		return "", nil, ErrNotFound
	}
	return "Rechnung März.pdf", []byte("%PDF"), nil
}

func (f fakeSource) AddKeyword(_ context.Context, creds Credentials, id, keyword string) error {
	if err := f.check(creds); err != nil {
		return err
	}
	if !validKeyword(keyword) {
		return ErrInvalidKeyword
	}
	if id != "1.2.3" {
		return ErrNotFound
	}
	return nil
}

func do(t *testing.T, path string, creds *Credentials) *httptest.ResponseRecorder {
	t.Helper()
	return doRequest(t, httptest.NewRequest(http.MethodGet, path, nil), creds)
}

func doRequest(t *testing.T, req *http.Request, creds *Credentials) *httptest.ResponseRecorder {
	t.Helper()
	if creds != nil {
		req.SetBasicAuth(creds.User, creds.Password)
	}
	rec := httptest.NewRecorder()
	newHandler(fakeSource{}).ServeHTTP(rec, req)
	return rec
}

func TestHandler(t *testing.T) {
	authFailureDelay = 0

	if rec := do(t, "/healthz", nil); rec.Code != http.StatusOK {
		t.Errorf("healthz: %d", rec.Code)
	}
	if rec := do(t, "/v1/attachments", nil); rec.Code != http.StatusUnauthorized {
		t.Errorf("ohne Zugangsdaten: %d", rec.Code)
	}
	rec := do(t, "/v1/attachments", &Credentials{User: testCreds.User, Password: "falsch"})
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("falsches Passwort: %d", rec.Code)
	}
	if h := rec.Header().Get("WWW-Authenticate"); h == "" || h[:5] == "Basic" {
		t.Errorf("WWW-Authenticate darf nicht Basic sein: %q", h)
	}

	rec = do(t, "/v1/attachments", &testCreds)
	var body struct{ Attachments []Attachment }
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &body) != nil || len(body.Attachments) != 1 {
		t.Errorf("Liste: %d %s", rec.Code, rec.Body)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("Cache-Control fehlt")
	}

	rec = do(t, "/v1/attachments/1.2.3", &testCreds)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" || rec.Body.String() != "%PDF" {
		t.Errorf("Download: %d %v", rec.Code, rec.Header())
	}
	if cd := rec.Header().Get("Content-Disposition"); cd != "attachment; filename*=utf-8''Rechnung%20M%C3%A4rz.pdf" {
		t.Errorf("Content-Disposition: %q", cd)
	}
	if rec := do(t, "/v1/attachments/9.9.9", &testCreds); rec.Code != http.StatusNotFound {
		t.Errorf("unbekannte ID: %d", rec.Code)
	}
}

func TestHandlerKeyword(t *testing.T) {
	authFailureDelay = 0
	post := func(id, body string, creds *Credentials) int {
		req := httptest.NewRequest(http.MethodPost, "/v1/attachments/"+id+"/keyword", strings.NewReader(body))
		return doRequest(t, req, creds).Code
	}
	for _, tc := range []struct {
		name, id, body string
		creds          *Credentials
		want           int
	}{
		{"ok", "1.2.3", `{"keyword":"erledigt"}`, &testCreds, http.StatusNoContent},
		{"ohne Zugangsdaten", "1.2.3", `{"keyword":"erledigt"}`, nil, http.StatusUnauthorized},
		{"unbekannte ID", "9.9.9", `{"keyword":"erledigt"}`, &testCreds, http.StatusNotFound},
		{"ungültiges Schlagwort", "1.2.3", `{"keyword":"mit leerzeichen"}`, &testCreds, http.StatusBadRequest},
		{"kein JSON", "1.2.3", `erledigt`, &testCreds, http.StatusBadRequest},
	} {
		if got := post(tc.id, tc.body, tc.creds); got != tc.want {
			t.Errorf("%s: erwartet %d, erhalten %d", tc.name, tc.want, got)
		}
	}
}
