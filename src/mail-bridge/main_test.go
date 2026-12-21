package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

type fakeSource struct{}

func (fakeSource) ListPDFAttachments(context.Context) ([]Attachment, error) {
	return []Attachment{{ID: "1.2.3", Filename: "a.pdf"}}, nil
}

func (fakeSource) Download(_ context.Context, id string) (string, []byte, error) {
	if id != "1.2.3" {
		return "", nil, ErrNotFound
	}
	return "Rechnung März.pdf", []byte("%PDF"), nil
}

const testToken = "0123456789abcdef0123456789abcdef"

func do(t *testing.T, path, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	newHandler(testToken, fakeSource{}).ServeHTTP(rec, req)
	return rec
}

func TestHandler(t *testing.T) {
	if rec := do(t, "/healthz", ""); rec.Code != http.StatusOK {
		t.Errorf("healthz: %d", rec.Code)
	}
	if rec := do(t, "/v1/attachments", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("ohne Token: %d", rec.Code)
	}
	if rec := do(t, "/v1/attachments", "falsch"); rec.Code != http.StatusUnauthorized {
		t.Errorf("falsches Token: %d", rec.Code)
	}

	rec := do(t, "/v1/attachments", testToken)
	var body struct{ Attachments []Attachment }
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &body) != nil || len(body.Attachments) != 1 {
		t.Errorf("Liste: %d %s", rec.Code, rec.Body)
	}

	rec = do(t, "/v1/attachments/1.2.3", testToken)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" || rec.Body.String() != "%PDF" {
		t.Errorf("Download: %d %v", rec.Code, rec.Header())
	}
	if cd := rec.Header().Get("Content-Disposition"); cd != "attachment; filename*=utf-8''Rechnung%20M%C3%A4rz.pdf" {
		t.Errorf("Content-Disposition: %q", cd)
	}
	if rec := do(t, "/v1/attachments/9.9.9", testToken); rec.Code != http.StatusNotFound {
		t.Errorf("unbekannte ID: %d", rec.Code)
	}
}
