package main

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/quotedprintable"
	"strconv"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-message/charset"
)

// IMAPConfig beschreibt den IMAP-Server, an dem sich alle Benutzer anmelden.
type IMAPConfig struct {
	Addr     string // host:port
	Security string // "tls" (IMAPS, Port 993) oder "starttls" (Port 143)
	Mailbox  string // z.B. "INBOX"
	// MaxMessages begrenzt die Anzahl der (neuesten) Nachrichten, die durchsucht werden.
	MaxMessages uint32

	tlsConfig *tls.Config // nur für Tests (selbst signiertes Zertifikat)
}

// Credentials sind die persönlichen Zugangsdaten eines Benutzers; sie kommen
// mit jeder HTTP-Anfrage und werden nicht gespeichert.
type Credentials struct {
	User     string
	Password string
}

// Attachment beschreibt einen PDF-Anhang einer Nachricht.
type Attachment struct {
	ID       string    `json:"id"`
	From     string    `json:"from"`
	Subject  string    `json:"subject"`
	Date     time.Time `json:"date"`
	Filename string    `json:"filename"`
	// Keywords sind die Schlagworte der Nachricht (IMAP-Keywords ohne
	// System-Flags wie \Seen), z.B. die Thunderbird-Schlagworte.
	Keywords []string `json:"keywords"`
}

var (
	// ErrNotFound wird geliefert, wenn ein Anhang nicht (mehr) existiert.
	ErrNotFound = errors.New("Anhang nicht gefunden")
	// ErrAuth wird geliefert, wenn der IMAP-Server die Anmeldung ablehnt.
	ErrAuth = errors.New("IMAP-Anmeldung fehlgeschlagen: Benutzername oder Passwort falsch")
	// ErrInvalidKeyword wird geliefert, wenn ein Schlagwort kein gültiges IMAP-Keyword ist.
	ErrInvalidKeyword = errors.New("ungültiges Schlagwort: erlaubt sind 1 bis 64 Zeichen ohne Leerzeichen und ohne ( ) { % * \" \\ ]")
	// ErrKeywordsUnsupported wird geliefert, wenn der Ordner keine eigenen Schlagworte speichert.
	ErrKeywordsUnsupported = errors.New("der IMAP-Ordner speichert keine eigenen Schlagworte")
)

var wordDecoder = &mime.WordDecoder{CharsetReader: charset.Reader}

// Mailbox greift per IMAP auf das Postfach zu. Für jede Anfrage wird eine
// eigene Verbindung mit den Zugangsdaten des Benutzers aufgebaut; das hält
// den Dienst zustandslos.
type Mailbox struct {
	cfg IMAPConfig
}

// connect baut die Verbindung auf und öffnet den Ordner, für das Lesen
// schreibgeschützt (EXAMINE), sonst mit SELECT.
// Die zurückgegebene Funktion beendet die Verbindung; sie wird außerdem
// geschlossen, sobald ctx abgebrochen wird.
func (m *Mailbox) connect(ctx context.Context, creds Credentials, readOnly bool) (*imapclient.Client, *imap.SelectData, func(), error) {
	opts := &imapclient.Options{WordDecoder: wordDecoder, TLSConfig: m.cfg.tlsConfig}
	var (
		c   *imapclient.Client
		err error
	)
	switch m.cfg.Security {
	case "starttls":
		c, err = imapclient.DialStartTLS(m.cfg.Addr, opts)
	default:
		c, err = imapclient.DialTLS(m.cfg.Addr, opts)
	}
	if err != nil {
		return nil, nil, nil, fmt.Errorf("Verbindung zu %s fehlgeschlagen: %w", m.cfg.Addr, err)
	}
	stop := context.AfterFunc(ctx, func() { _ = c.Close() })
	closeFn := func() {
		if stop() {
			_ = c.Logout().Wait()
		}
		_ = c.Close()
	}

	if err := c.Login(creds.User, creds.Password).Wait(); err != nil {
		closeFn()
		var imapErr *imap.Error
		if errors.As(err, &imapErr) && imapErr.Type == imap.StatusResponseTypeNo {
			return nil, nil, nil, ErrAuth
		}
		return nil, nil, nil, fmt.Errorf("IMAP-Anmeldung fehlgeschlagen: %w", err)
	}
	sel, err := c.Select(m.cfg.Mailbox, &imap.SelectOptions{ReadOnly: readOnly}).Wait()
	if err != nil {
		closeFn()
		return nil, nil, nil, fmt.Errorf("Ordner %q kann nicht geöffnet werden: %w", m.cfg.Mailbox, err)
	}
	return c, sel, closeFn, nil
}

// ListPDFAttachments liefert alle PDF-Anhänge der neuesten Nachrichten.
func (m *Mailbox) ListPDFAttachments(ctx context.Context, creds Credentials) ([]Attachment, error) {
	c, sel, closeFn, err := m.connect(ctx, creds, true)
	if err != nil {
		return nil, err
	}
	defer closeFn()

	result := []Attachment{}
	if sel.NumMessages == 0 {
		return result, nil
	}
	first := uint32(1)
	if m.cfg.MaxMessages > 0 && sel.NumMessages > m.cfg.MaxMessages {
		first = sel.NumMessages - m.cfg.MaxMessages + 1
	}
	var seq imap.SeqSet
	seq.AddRange(first, sel.NumMessages)

	msgs, err := c.Fetch(seq, &imap.FetchOptions{
		UID:           true,
		Flags:         true,
		Envelope:      true,
		BodyStructure: &imap.FetchItemBodyStructure{Extended: true},
	}).Collect()
	if err != nil {
		return nil, fmt.Errorf("Nachrichten können nicht gelesen werden: %w", err)
	}

	// Neueste Nachrichten zuerst.
	for i := len(msgs) - 1; i >= 0; i-- {
		msg := msgs[i]
		if msg.BodyStructure == nil {
			continue
		}
		keywords := keywordsOf(msg.Flags)
		var from, subject string
		var date time.Time
		if env := msg.Envelope; env != nil {
			subject, date = env.Subject, env.Date
			if len(env.From) > 0 {
				from = env.From[0].Addr()
			}
		}
		msg.BodyStructure.Walk(func(path []int, part imap.BodyStructure) bool {
			single, ok := part.(*imap.BodyStructureSinglePart)
			if !ok {
				return true
			}
			// Weitergeleitete Nachrichten (message/rfc822) nicht durchsuchen.
			if single.MediaType() == "message/rfc822" {
				return false
			}
			if filename, ok := pdfFilename(single); ok {
				result = append(result, Attachment{
					ID:       formatID(sel.UIDValidity, msg.UID, path),
					From:     from,
					Subject:  subject,
					Date:     date,
					Filename: filename,
					Keywords: keywords,
				})
			}
			return true
		})
	}
	return result, nil
}

// Download liefert den dekodierten Inhalt eines PDF-Anhangs.
func (m *Mailbox) Download(ctx context.Context, creds Credentials, id string) (filename string, data []byte, err error) {
	uidValidity, uid, path, err := parseID(id)
	if err != nil {
		return "", nil, ErrNotFound
	}
	c, sel, closeFn, err := m.connect(ctx, creds, true)
	if err != nil {
		return "", nil, err
	}
	defer closeFn()
	if sel.UIDValidity != uidValidity {
		return "", nil, ErrNotFound
	}

	section := &imap.FetchItemBodySection{Part: path, Peek: true}
	msgs, err := c.Fetch(imap.UIDSetNum(uid), &imap.FetchOptions{
		BodyStructure: &imap.FetchItemBodyStructure{Extended: true},
		BodySection:   []*imap.FetchItemBodySection{section},
	}).Collect()
	if err != nil {
		return "", nil, fmt.Errorf("Anhang kann nicht gelesen werden: %w", err)
	}
	if len(msgs) != 1 || msgs[0].BodyStructure == nil {
		return "", nil, ErrNotFound
	}
	part := findPart(msgs[0].BodyStructure, path)
	if part == nil {
		return "", nil, ErrNotFound
	}
	filename, ok := pdfFilename(part)
	if !ok {
		return "", nil, ErrNotFound
	}
	raw := msgs[0].FindBodySection(section)
	if raw == nil {
		return "", nil, ErrNotFound
	}
	data, err = decodeTransferEncoding(part.Encoding, raw)
	if err != nil {
		return "", nil, fmt.Errorf("Anhang kann nicht dekodiert werden: %w", err)
	}
	return filename, data, nil
}

// AddKeyword setzt ein Schlagwort (IMAP-Keyword) an der Nachricht, zu der
// der Anhang gehört. Das ist der einzige schreibende Zugriff der mail-bridge;
// ist das Schlagwort schon gesetzt, ändert sich nichts.
func (m *Mailbox) AddKeyword(ctx context.Context, creds Credentials, id, keyword string) error {
	if !validKeyword(keyword) {
		return ErrInvalidKeyword
	}
	uidValidity, uid, _, err := parseID(id)
	if err != nil {
		return ErrNotFound
	}
	c, sel, closeFn, err := m.connect(ctx, creds, false)
	if err != nil {
		return err
	}
	defer closeFn()
	if sel.UIDValidity != uidValidity {
		return ErrNotFound
	}
	if !keywordAllowed(sel.PermanentFlags, keyword) {
		return ErrKeywordsUnsupported
	}

	// STORE meldet keinen Fehler für unbekannte UIDs, daher vorher prüfen.
	uids := imap.UIDSetNum(uid)
	msgs, err := c.Fetch(uids, &imap.FetchOptions{UID: true}).Collect()
	if err != nil {
		return fmt.Errorf("Nachricht kann nicht gelesen werden: %w", err)
	}
	if len(msgs) != 1 {
		return ErrNotFound
	}
	store := &imap.StoreFlags{Op: imap.StoreFlagsAdd, Silent: true, Flags: []imap.Flag{imap.Flag(keyword)}}
	if err := c.Store(uids, store, nil).Close(); err != nil {
		return fmt.Errorf("Schlagwort kann nicht gesetzt werden: %w", err)
	}
	return nil
}

// keywordsOf liefert die Schlagworte aus den Flags einer Nachricht.
func keywordsOf(flags []imap.Flag) []string {
	keywords := []string{}
	for _, f := range flags {
		if !strings.HasPrefix(string(f), "\\") {
			keywords = append(keywords, string(f))
		}
	}
	return keywords
}

// validKeyword prüft, ob ein Schlagwort ein IMAP-Atom ohne führenden Backslash ist (RFC 3501).
func validKeyword(keyword string) bool {
	if keyword == "" || len(keyword) > 64 {
		return false
	}
	for _, r := range keyword {
		if r <= 0x20 || r >= 0x7f || strings.ContainsRune(`(){%*"\]`, r) {
			return false
		}
	}
	return true
}

// keywordAllowed prüft anhand von PERMANENTFLAGS, ob der Server das
// Schlagwort dauerhaft speichert. Ohne Angabe entscheidet der Server selbst.
func keywordAllowed(permanent []imap.Flag, keyword string) bool {
	if permanent == nil {
		return true
	}
	for _, f := range permanent {
		if f == imap.FlagWildcard || strings.EqualFold(string(f), keyword) {
			return true
		}
	}
	return false
}

// pdfFilename prüft, ob ein Teil ein PDF-Anhang ist, und liefert den Dateinamen.
func pdfFilename(part *imap.BodyStructureSinglePart) (string, bool) {
	filename := part.Filename()
	if decoded, err := wordDecoder.DecodeHeader(filename); err == nil {
		filename = decoded
	}
	isPDF := part.MediaType() == "application/pdf" ||
		strings.HasSuffix(strings.ToLower(filename), ".pdf")
	if !isPDF {
		return "", false
	}
	if filename == "" {
		filename = "anhang.pdf"
	}
	return filename, true
}

func findPart(bs imap.BodyStructure, want []int) *imap.BodyStructureSinglePart {
	var found *imap.BodyStructureSinglePart
	bs.Walk(func(path []int, part imap.BodyStructure) bool {
		if single, ok := part.(*imap.BodyStructureSinglePart); ok && equalPath(path, want) {
			found = single
			return false
		}
		return found == nil
	})
	return found
}

func equalPath(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func decodeTransferEncoding(encoding string, raw []byte) ([]byte, error) {
	r := strings.NewReader(string(raw))
	switch strings.ToLower(encoding) {
	case "base64":
		return io.ReadAll(base64.NewDecoder(base64.StdEncoding, r))
	case "quoted-printable":
		return io.ReadAll(quotedprintable.NewReader(r))
	default: // 7bit, 8bit, binary
		return raw, nil
	}
}

// Die ID eines Anhangs hat die Form "<UIDVALIDITY>.<UID>.<Teil>", z.B. "1700000000.42.2-1".
// Über UIDVALIDITY wird erkannt, wenn sich die UIDs des Ordners geändert haben.
func formatID(uidValidity uint32, uid imap.UID, path []int) string {
	parts := make([]string, len(path))
	for i, p := range path {
		parts[i] = strconv.Itoa(p)
	}
	return fmt.Sprintf("%d.%d.%s", uidValidity, uid, strings.Join(parts, "-"))
}

func parseID(id string) (uidValidity uint32, uid imap.UID, path []int, err error) {
	fields := strings.Split(id, ".")
	if len(fields) != 3 {
		return 0, 0, nil, errors.New("ungültige ID")
	}
	v, err := strconv.ParseUint(fields[0], 10, 32)
	if err != nil {
		return 0, 0, nil, err
	}
	u, err := strconv.ParseUint(fields[1], 10, 32)
	if err != nil || u == 0 {
		return 0, 0, nil, errors.New("ungültige UID")
	}
	for _, s := range strings.Split(fields[2], "-") {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 {
			return 0, 0, nil, errors.New("ungültiger Teil")
		}
		path = append(path, n)
	}
	return uint32(v), imap.UID(u), path, nil
}
