package domain

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxMessageBodyRunes bounds an owner-written message. It keeps the encrypted
// booking snapshot (which carries the templates) below its plaintext limit.
const MaxMessageBodyRunes = 1000

// Variables an owner may use in a full booking message body.
var BookingMessageVariables = []string{"cliente", "barbearia", "servico", "profissional", "data", "dia_semana", "hora", "valor", "endereco", "codigo"}

// Variables an owner may use in an announcement sent to contacts.
var AnnouncementVariables = []string{"cliente", "barbearia"}

// ValidMessageBody accepts an empty body (use the default text). Otherwise the
// body is valid UTF-8 within the size limit, contains no control or invisible
// formatting characters besides line breaks, and every {name} is a known
// variable. A brace outside a variable is rejected so typos are not sent.
func ValidMessageBody(s string, variables []string) bool {
	if s == "" {
		return true
	}
	if !utf8.ValidString(s) || utf8.RuneCountInString(s) > MaxMessageBodyRunes || strings.TrimSpace(s) == "" {
		return false
	}
	if strings.IndexFunc(s, func(r rune) bool {
		return r != '\n' && (unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Zl, r) || unicode.Is(unicode.Zp, r))
	}) >= 0 {
		return false
	}
	_, ok := splitTemplate(s, variables)
	return ok
}

// RenderMessageBody replaces each {name} with its value. Values are single-line
// text prepared by the caller. It returns false for an invalid body.
func RenderMessageBody(s string, variables []string, values map[string]string) (string, bool) {
	if !ValidMessageBody(s, variables) || s == "" {
		return "", false
	}
	parts, _ := splitTemplate(s, variables)
	var b strings.Builder
	for _, p := range parts {
		if p.variable {
			b.WriteString(values[p.text])
		} else {
			b.WriteString(p.text)
		}
	}
	return strings.TrimSpace(b.String()), true
}

type templatePart struct {
	text     string
	variable bool
}

func splitTemplate(s string, variables []string) ([]templatePart, bool) {
	known := make(map[string]bool, len(variables))
	for _, v := range variables {
		known[v] = true
	}
	var parts []templatePart
	for s != "" {
		open := strings.IndexAny(s, "{}")
		if open < 0 {
			parts = append(parts, templatePart{text: s})
			break
		}
		if s[open] == '}' {
			return nil, false
		}
		end := strings.IndexByte(s[open:], '}')
		if end < 0 {
			return nil, false
		}
		name := s[open+1 : open+end]
		if !known[name] {
			return nil, false
		}
		if open > 0 {
			parts = append(parts, templatePart{text: s[:open]})
		}
		parts = append(parts, templatePart{text: name, variable: true})
		s = s[open+end+1:]
	}
	return parts, true
}
