package domain_test

import (
	"strings"
	"testing"

	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
)

func TestMessageBodyValidation(t *testing.T) {
	vars := domain.BookingMessageVariables
	for _, ok := range []string{"", "Oi {cliente}!\n\nTe esperamos {data} às {hora}.", "Sem variáveis", strings.Repeat("a", domain.MaxMessageBodyRunes)} {
		if !domain.ValidMessageBody(ok, vars) {
			t.Fatalf("valid body refused: %q", ok)
		}
	}
	for _, bad := range []string{"   \n ", "Oi {nome}", "Oi {cliente", "chave } solta", "Oi {}", "tab\taqui", "invisível\u200b", "linha\u2028", strings.Repeat("a", domain.MaxMessageBodyRunes+1), "\xff"} {
		if domain.ValidMessageBody(bad, vars) {
			t.Fatalf("invalid body accepted: %q", bad)
		}
	}
	if domain.ValidMessageBody("Oi {codigo}", domain.AnnouncementVariables) {
		t.Fatal("booking variable accepted in announcement")
	}
}

func TestMessageBodyRendering(t *testing.T) {
	got, ok := domain.RenderMessageBody("  Oi {cliente}, aqui é a {barbearia}.\n{cliente}!  ", domain.AnnouncementVariables,
		map[string]string{"cliente": "Ana", "barbearia": "Navalha"})
	if !ok || got != "Oi Ana, aqui é a Navalha.\nAna!" {
		t.Fatalf("got %q", got)
	}
	if _, ok := domain.RenderMessageBody("", domain.AnnouncementVariables, nil); ok {
		t.Fatal("empty body rendered")
	}
	// A value containing braces is inserted literally, never re-expanded.
	got, _ = domain.RenderMessageBody("{cliente}", domain.AnnouncementVariables, map[string]string{"cliente": "{barbearia}"})
	if got != "{barbearia}" {
		t.Fatalf("value re-expanded: %q", got)
	}
}
