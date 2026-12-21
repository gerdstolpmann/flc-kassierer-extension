package main

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"errors"
	"math/big"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-imap/v2/imapserver"
	"github.com/emersion/go-imap/v2/imapserver/imapmemserver"
)

var pdfContent = []byte("%PDF-1.4\n% Testinhalt äöü\n" + strings.Repeat("x", 200) + "\n%%EOF\n")

// Nachricht mit Text, PDF-Anhang (Dateiname RFC-2047-kodiert) und einem Bild.
func messageWithPDF() string {
	b64 := base64.StdEncoding.EncodeToString(pdfContent)
	var lines []string
	for len(b64) > 76 {
		lines = append(lines, b64[:76])
		b64 = b64[76:]
	}
	lines = append(lines, b64)
	return strings.ReplaceAll(`From: Lieferant <rechnung@lieferant.example>
To: kasse@verein.example
Subject: =?UTF-8?Q?Ihre_Rechnung_M=C3=A4rz?=
Date: Mon, 02 Mar 2026 10:00:00 +0100
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="XYZ"

--XYZ
Content-Type: text/plain; charset=utf-8

Anbei die Rechnung.
--XYZ
Content-Type: application/pdf; name="=?UTF-8?Q?Rechnung_M=C3=A4rz.pdf?="
Content-Disposition: attachment; filename="=?UTF-8?Q?Rechnung_M=C3=A4rz.pdf?="
Content-Transfer-Encoding: base64

`+strings.Join(lines, "\n")+`
--XYZ
Content-Type: image/png; name="logo.png"
Content-Disposition: attachment; filename="logo.png"
Content-Transfer-Encoding: base64

iVBORw0KGgo=
--XYZ--
`, "\n", "\r\n")
}

const messageWithoutPDF = "From: a@b.example\r\nSubject: Hallo\r\nDate: Mon, 02 Mar 2026 11:00:00 +0100\r\n\r\nNur Text.\r\n"

var (
	kasse    = Credentials{User: "kasse@verein.example", Password: "geheim"}
	vorstand = Credentials{User: "vorstand@verein.example", Password: "anderes"}
)

func startTestServer(t *testing.T) IMAPConfig {
	t.Helper()
	tlsCfg := selfSignedTLS(t)

	mem := imapmemserver.New()
	for _, u := range []Credentials{kasse, vorstand} {
		user := imapmemserver.NewUser(u.User, u.Password)
		if err := user.Create("INBOX", nil); err != nil {
			t.Fatal(err)
		}
		mem.AddUser(user)
	}
	srv := imapserver.New(&imapserver.Options{
		NewSession: func(*imapserver.Conn) (imapserver.Session, *imapserver.GreetingData, error) {
			return mem.NewSession(), nil, nil
		},
		Caps:         imap.CapSet{imap.CapIMAP4rev1: {}},
		InsecureAuth: true, // Verbindung ist bereits TLS
	})
	ln, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = srv.Serve(ln) }()
	t.Cleanup(func() { _ = srv.Close() })

	clientTLS := &tls.Config{RootCAs: x509.NewCertPool(), ServerName: "localhost"}
	clientTLS.RootCAs.AddCert(tlsCfg.Certificates[0].Leaf)
	cfg := IMAPConfig{
		Addr: ln.Addr().String(), Security: "tls",
		Mailbox: "INBOX", MaxMessages: 100, tlsConfig: clientTLS,
	}

	// Nachrichten in das Postfach von "kasse" einliefern; "vorstand" bleibt leer.
	c, err := imapclient.DialTLS(cfg.Addr, &imapclient.Options{TLSConfig: clientTLS})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if err := c.Login(kasse.User, kasse.Password).Wait(); err != nil {
		t.Fatal(err)
	}
	for _, msg := range []string{messageWithPDF(), messageWithoutPDF} {
		cmd := c.Append("INBOX", int64(len(msg)), nil)
		_, _ = cmd.Write([]byte(msg))
		_ = cmd.Close()
		if _, err := cmd.Wait(); err != nil {
			t.Fatal(err)
		}
	}
	return cfg
}

func TestMailboxListAndDownload(t *testing.T) {
	cfg := startTestServer(t)
	mb := &Mailbox{cfg: cfg}
	ctx := context.Background()

	list, err := mb.ListPDFAttachments(ctx, kasse)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 {
		t.Fatalf("erwartet 1 Anhang, erhalten %d: %+v", len(list), list)
	}
	a := list[0]
	if a.Filename != "Rechnung März.pdf" || a.Subject != "Ihre Rechnung März" || a.From != "rechnung@lieferant.example" {
		t.Errorf("unerwartete Metadaten: %+v", a)
	}

	filename, data, err := mb.Download(ctx, kasse, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if filename != a.Filename || !bytes.Equal(data, pdfContent) {
		t.Errorf("Download: %q, %d Bytes", filename, len(data))
	}

	// Das Bild (Teil 3) ist kein PDF und darf nicht geliefert werden.
	imageID := strings.TrimSuffix(a.ID, ".2") + ".3"
	if _, _, err := mb.Download(ctx, kasse, imageID); err != ErrNotFound {
		t.Errorf("erwartet ErrNotFound, erhalten %v", err)
	}
	// Falsche UIDVALIDITY.
	_, uid, _, _ := parseID(a.ID)
	if _, _, err := mb.Download(ctx, kasse, formatID(4242, uid, []int{2})); err != ErrNotFound {
		t.Errorf("erwartet ErrNotFound, erhalten %v", err)
	}
}

func TestMailboxAddKeyword(t *testing.T) {
	mb := &Mailbox{cfg: startTestServer(t)}
	ctx := context.Background()

	list, err := mb.ListPDFAttachments(ctx, kasse)
	if err != nil || len(list) != 1 {
		t.Fatalf("Liste: %v %+v", err, list)
	}
	if len(list[0].Keywords) != 0 {
		t.Errorf("anfangs keine Schlagworte erwartet: %v", list[0].Keywords)
	}
	id := list[0].ID
	for range 2 { // zweimal setzen ändert nichts
		if err := mb.AddKeyword(ctx, kasse, id, "erledigt"); err != nil {
			t.Fatal(err)
		}
	}
	list, err = mb.ListPDFAttachments(ctx, kasse)
	if err != nil || len(list) != 1 {
		t.Fatalf("Liste: %v %+v", err, list)
	}
	if kw := list[0].Keywords; len(kw) != 1 || kw[0] != "erledigt" {
		t.Errorf("Schlagworte: %v", kw)
	}

	if err := mb.AddKeyword(ctx, kasse, id, `\Deleted`); !errors.Is(err, ErrInvalidKeyword) {
		t.Errorf("System-Flag: erwartet ErrInvalidKeyword, erhalten %v", err)
	}
	_, uid, path, _ := parseID(id)
	if err := mb.AddKeyword(ctx, kasse, formatID(4242, uid, path), "erledigt"); !errors.Is(err, ErrNotFound) {
		t.Errorf("falsche UIDVALIDITY: erwartet ErrNotFound, erhalten %v", err)
	}
	v, _, _, _ := parseID(id)
	if err := mb.AddKeyword(ctx, kasse, formatID(v, 999, path), "erledigt"); !errors.Is(err, ErrNotFound) {
		t.Errorf("unbekannte UID: erwartet ErrNotFound, erhalten %v", err)
	}
	// Das Postfach von vorstand bleibt unberührt.
	if err := mb.AddKeyword(ctx, vorstand, id, "erledigt"); !errors.Is(err, ErrNotFound) {
		t.Errorf("fremdes Postfach: erwartet ErrNotFound, erhalten %v", err)
	}
}

func TestValidKeyword(t *testing.T) {
	for _, ok := range []string{"erledigt", "$label1", "Erledigt_2026", "a-b.c"} {
		if !validKeyword(ok) {
			t.Errorf("%q sollte gültig sein", ok)
		}
	}
	for _, bad := range []string{"", "mit leer", `\Seen`, "a(b", "a*", "a%", `a"`, "a]", "ä", strings.Repeat("x", 65)} {
		if validKeyword(bad) {
			t.Errorf("%q sollte ungültig sein", bad)
		}
	}
}

// Jeder Benutzer sieht nur sein eigenes Postfach.
func TestMailboxPerUser(t *testing.T) {
	mb := &Mailbox{cfg: startTestServer(t)}
	list, err := mb.ListPDFAttachments(context.Background(), vorstand)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 0 {
		t.Errorf("Postfach von vorstand sollte leer sein: %+v", list)
	}
}

func TestMailboxWrongPassword(t *testing.T) {
	mb := &Mailbox{cfg: startTestServer(t)}
	wrong := Credentials{User: kasse.User, Password: "falsch"}
	if _, err := mb.ListPDFAttachments(context.Background(), wrong); !errors.Is(err, ErrAuth) {
		t.Fatalf("erwartet ErrAuth, erhalten %v", err)
	}
}

func TestParseID(t *testing.T) {
	v, uid, path, err := parseID(formatID(123, 45, []int{2, 1}))
	if err != nil || v != 123 || uid != 45 || len(path) != 2 || path[0] != 2 || path[1] != 1 {
		t.Fatalf("parseID: %v %v %v %v", v, uid, path, err)
	}
	for _, bad := range []string{"", "1.2", "a.1.1", "1.0.1", "1.1.0", "1.1.x", "1.1.1.1"} {
		if _, _, _, err := parseID(bad); err == nil {
			t.Errorf("parseID(%q) sollte fehlschlagen", bad)
		}
	}
}

func selfSignedTLS(t *testing.T) *tls.Config {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "localhost"},
		DNSNames:     []string{"localhost"},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}}}
}
